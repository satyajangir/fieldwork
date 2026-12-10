import { useEffect, useRef, useState } from 'react';
import Notice from './Notice.jsx';
import { loadGoogleMaps } from '../utils/googleMapsLoader.js';

export default function StaffRouteMap({ stops }) {
  const mapRef = useRef(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
    if (!apiKey || !mapRef.current || !stops.length) return;

    let active = true;
    const markers = [];

    loadGoogleMaps(apiKey)
      .then(async (maps) => {
        if (!active || !maps?.importLibrary || !mapRef.current) return;
        const { Map } = await maps.importLibrary('maps');
        if (!active || !mapRef.current) return;

        const map = new Map(mapRef.current, {
          center: { lat: stops[0].lat, lng: stops[0].lng },
          zoom: 12,
          streetViewControl: false,
          mapTypeControl: false,
        });
        const bounds = new maps.LatLngBounds();
        const info = new maps.InfoWindow();

        stops.forEach((stop, idx) => {
          const pos = { lat: stop.lat, lng: stop.lng };
          bounds.extend(pos);
          const marker = new maps.Marker({
            map,
            position: pos,
            label: String(idx + 1),
            title: stop.title,
          });
          marker.addListener('click', () => {
            const container = document.createElement('div');
            container.style.color = '#193e31';
            container.style.fontSize = '13px';
            container.style.maxWidth = '220px';

            const title = document.createElement('strong');
            title.textContent = `${idx + 1}. ${stop.title ?? ''}`;

            const details = document.createElement('span');
            details.textContent = `${stop.kind ?? ''} · ${stop.address ?? ''}`;

            container.append(title, document.createElement('br'), details);

            const lat = Number(stop.lat);
            const lng = Number(stop.lng);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
              const link = document.createElement('a');
              link.href = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;
              link.target = '_blank';
              link.rel = 'noopener noreferrer';
              link.textContent = 'Navigate';
              container.append(document.createElement('br'), link);
            }

            info.setContent(container);
            info.open(map, marker);
          });
          markers.push(marker);
        });

        if (stops.length > 1) {
          map.fitBounds(bounds, 48);
        }
      })
      .catch((err) => {
        if (active) setError(err.message || 'Unable to load route map.');
      });

    return () => {
      active = false;
      markers.forEach((m) => m.setMap(null));
    };
  }, [stops]);

  return (
    <div className="admin-filter-card">
      <Notice>{error}</Notice>
      <div ref={mapRef} className="map-locator-canvas" style={{ height: '300px' }} />
    </div>
  );
}
