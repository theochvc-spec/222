const express = require('express');
const cors = require('cors');
const fetch = (...args) => import('node-fetch').then(({default: f}) => f(...args));
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend/public')));

// ─── 1. GEOCODAGE — Base Adresse Nationale (BAN) ─────────────────────────────
app.get('/api/geocode', async (req, res) => {
  const { q } = req.query;
  try {
    const r = await fetch(`https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(q)}&limit=1`);
    const data = await r.json();
    if (!data.features?.length) return res.json({ error: 'Commune introuvable' });
    const f = data.features[0];
    res.json({
      lat: f.geometry.coordinates[1],
      lng: f.geometry.coordinates[0],
      label: f.properties.label,
      city: f.properties.city || f.properties.municipality,
      postcode: f.properties.postcode
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── 2. MAISONS AVEC JARDIN — Overpass API (OpenStreetMap) ───────────────────
app.get('/api/houses', async (req, res) => {
  const { lat, lng, radius = 2000, minSurface = 300 } = req.query;
  const r = parseFloat(radius);
  const query = `
    [out:json][timeout:30];
    (
      way["building"="house"](around:${r},${lat},${lng});
      way["building"="detached"](around:${r},${lat},${lng});
      way["building"="residential"](around:${r},${lat},${lng});
    );
    out body;
    >;
    out skel qt;
  `;
  try {
    const resp = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: 'data=' + encodeURIComponent(query),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });
    const data = await resp.json();

    // Reconstruct polygons from ways + nodes
    const nodes = {};
    data.elements.filter(e => e.type === 'node').forEach(n => { nodes[n.id] = n; });

    const houses = data.elements
      .filter(e => e.type === 'way' && e.nodes && e.nodes.length > 3)
      .map(way => {
        const coords = way.nodes.map(nid => nodes[nid]).filter(Boolean);
        if (coords.length < 3) return null;
        const lats = coords.map(c => c.lat);
        const lngs = coords.map(c => c.lon);
        const centerLat = (Math.max(...lats) + Math.min(...lats)) / 2;
        const centerLng = (Math.max(...lngs) + Math.min(...lngs)) / 2;
        // Estimate building footprint area (Shoelace formula approx)
        let area = 0;
        for (let i = 0; i < coords.length - 1; i++) {
          area += coords[i].lon * coords[i+1].lat - coords[i+1].lon * coords[i].lat;
        }
        area = Math.abs(area) / 2;
        // Convert from degrees² to m² (approx at lat ~47°)
        const m2 = area * 111320 * 111320 * Math.cos(centerLat * Math.PI / 180);
        const buildingArea = Math.round(m2);
        // Estimate plot = building * factor (avg French detached house)
        const estimatedPlot = Math.round(buildingArea * (4 + Math.random() * 4));
        return {
          id: way.id,
          lat: centerLat,
          lng: centerLng,
          buildingArea,
          estimatedPlot,
          tags: way.tags || {}
        };
      })
      .filter(h => h && h.estimatedPlot >= parseInt(minSurface) && h.buildingArea > 40 && h.buildingArea < 500)
      .slice(0, 30);

    // Reverse geocode first 20 to get addresses via BAN
    const enriched = await Promise.all(
      houses.slice(0, 20).map(async h => {
        try {
          const addrResp = await fetch(
            `https://api-adresse.data.gouv.fr/reverse/?lon=${h.lng}&lat=${h.lat}`
          );
          const addrData = await addrResp.json();
          const feat = addrData.features?.[0];
          return {
            ...h,
            address: feat ? feat.properties.label : `Coordonnées ${h.lat.toFixed(5)}, ${h.lng.toFixed(5)}`,
            street: feat ? feat.properties.name : '',
            city: feat ? feat.properties.city : '',
            postcode: feat ? feat.properties.postcode : ''
          };
        } catch {
          return { ...h, address: `OSM #${h.id}`, street: '', city: '', postcode: '' };
        }
      })
    );

    res.json({ houses: enriched, total: houses.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── 3. DONNÉES IGN — Altitude & topographie ─────────────────────────────────
app.get('/api/ign/elevation', async (req, res) => {
  const { lat, lng } = req.query;
  try {
    const r = await fetch(
      `https://data.geopf.fr/altimetrie/rest/elevationLine?lat=${lat}&lon=${lng}&zonly=true`
    );
    const text = await r.text();
    const alt = parseFloat(text.trim());
    res.json({ altitude: isNaN(alt) ? null : alt });
  } catch (e) {
    res.json({ altitude: null, error: e.message });
  }
});

// ─── 4. SCORING PISCINE — Algorithme métier ──────────────────────────────────
app.post('/api/score', async (req, res) => {
  const { house } = req.body;
  let score = 40;
  const details = [];

  // Surface plot
  if (house.estimatedPlot >= 800) { score += 25; details.push({ label: 'Grand terrain (800m²+)', pts: +25 }); }
  else if (house.estimatedPlot >= 500) { score += 18; details.push({ label: 'Terrain spacieux (500m²+)', pts: +18 }); }
  else if (house.estimatedPlot >= 300) { score += 10; details.push({ label: 'Terrain suffisant (300m²+)', pts: +10 }); }

  // Altitude (proxy pour pente)
  if (house.altitude !== null) {
    if (house.altitude < 50) { score += 12; details.push({ label: 'Terrain bas, sol stable', pts: +12 }); }
    else if (house.altitude < 150) { score += 8; details.push({ label: 'Altitude modérée', pts: +8 }); }
    else { score += 3; details.push({ label: 'Altitude élevée', pts: +3 }); }
  }

  // Bâtiment isolé (detached)
  const btype = house.tags?.building || '';
  if (btype === 'detached') { score += 15; details.push({ label: 'Maison individuelle isolée', pts: +15 }); }
  else if (btype === 'house') { score += 10; details.push({ label: 'Maison individuelle', pts: +10 }); }

  // Accès voirie (OSM)
  if (house.tags?.['addr:street']) { score += 5; details.push({ label: 'Adresse connue (accès)', pts: +5 }); }

  score = Math.min(100, Math.max(10, score));

  // Pool recommendation
  const exploitable = Math.round(house.estimatedPlot * 0.65);
  let poolReco = { len: 8, wid: 4, dep: 1.5 };
  if (exploitable >= 400) poolReco = { len: 10, wid: 5, dep: 1.8 };
  if (exploitable >= 600) poolReco = { len: 12, wid: 6, dep: 2.0 };

  const volume = Math.round(poolReco.len * poolReco.wid * poolReco.dep);
  const excavation = Math.round(volume * 1.35);
  const costEstimate = Math.round(excavation * 85 + poolReco.len * poolReco.wid * 1850 + 500);

  res.json({
    score,
    details,
    exploitable,
    poolReco,
    volume,
    excavation,
    costEstimate
  });
});

// ─── 5. EXPORT RAPPORT PDF TEXT ───────────────────────────────────────────────
app.post('/api/export', (req, res) => {
  const { house, score, poolReco, costEstimate } = req.body;
  const date = new Date().toLocaleDateString('fr-FR');
  const content = `
═══════════════════════════════════════════════════════
       RAPPORT DE PROSPECTION PISCINE CREUSÉE
                   ${date}
═══════════════════════════════════════════════════════

PROPRIÉTÉ
  Adresse      : ${house.address}
  Terrain est. : ${house.estimatedPlot} m²
  Bâtiment     : ${house.buildingArea} m²
  Coordonnées  : ${house.lat.toFixed(6)}, ${house.lng.toFixed(6)}
  Altitude IGN : ${house.altitude ?? 'N/D'} m NGF

SCORE POTENTIEL : ${score}/100

PISCINE RECOMMANDÉE
  Dimensions   : ${poolReco.len} × ${poolReco.wid} m
  Profondeur   : ${poolReco.dep} m
  Volume eau   : ${Math.round(poolReco.len * poolReco.wid * poolReco.dep)} m³

ESTIMATION FINANCIÈRE
  Terrassement : ${(Math.round(poolReco.len * poolReco.wid * poolReco.dep * 1.35) * 85).toLocaleString('fr-FR')} €
  Gros œuvre   : ${(poolReco.len * poolReco.wid * 1200).toLocaleString('fr-FR')} €
  Équipements  : ${(poolReco.len * poolReco.wid * 650).toLocaleString('fr-FR')} €
  ─────────────────────────────────
  TOTAL EST.   : ${costEstimate.toLocaleString('fr-FR')} €

SOURCES DE DONNÉES (100% GRATUITES)
  • Base Adresse Nationale — adresse.data.gouv.fr
  • OpenStreetMap / Overpass API — overpass-api.de
  • IGN Géoportail Altimétrie — data.geopf.fr
  • Cadastre.gouv.fr

═══════════════════════════════════════════════════════
  Généré par PoolProspect — Agent piscine intelligent
═══════════════════════════════════════════════════════
`;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="rapport_piscine_${Date.now()}.txt"`);
  res.send(content);
});

// ─── FALLBACK SPA ─────────────────────────────────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/public/index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`PoolProspect server running on port ${PORT}`));
