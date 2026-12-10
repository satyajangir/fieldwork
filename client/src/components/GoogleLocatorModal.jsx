import { useCallback, useEffect, useRef, useState } from 'react';
import {
  JAIPUR_CENTER,
  JAIPUR_SUPPLY_ZONES,
  findJaipurSupplyZone,
  isWithinJaipurSupplyArea,
} from '@fieldwork/shared/serviceAreas';
import Modal from './Modal.jsx';
import Notice from './Notice.jsx';
import { loadGoogleMaps } from '../utils/googleMapsLoader.js';

export default function GoogleLocatorModal({
  open,
  onClose,
  onPick,
  zones = JAIPUR_SUPPLY_ZONES,
}) {
  const mapRef = useRef(null);
  const mapObjRef = useRef(null);
  const markerRef = useRef(null);
  const reverseGeocodeRef = useRef(null);
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);
  const [picked, setPicked] = useState(null);

  const locateMe = useCallback((silent = false) => {
    if (!navigator.geolocation) {
      if (!silent) setError('Geolocation is not supported by your browser.');
      return;
    }
    if (!window.isSecureContext) {
      if (!silent) {
        setError(
          'Browser location requires HTTPS or http://localhost. Click the map to drop a pin, or open via http://localhost:5173.'
        );
      }
      return;
    }

    setLocating(true);
    if (!silent) setError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const center = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (silent && !findJaipurSupplyZone(center.lat, center.lng, zones)) {
          return;
        }
        if (mapObjRef.current && markerRef.current) {
          mapObjRef.current.setCenter(center);
          mapObjRef.current.setZoom(15);
          markerRef.current.setPosition(center);
          reverseGeocodeRef.current?.(center);
        }
      },
      (geoErr) => {
        setLocating(false);
        if (!silent) {
          setError(
            geoErr.code === 1
              ? 'Location permission was denied. Allow location access in your browser or click the map.'
              : geoErr.message || 'Unable to determine your current location.'
          );
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  }, []);

  useEffect(() => {
    if (!open) return;
    setError('');
    setPicked(null);

    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      setError('Google Maps API key (VITE_GOOGLE_MAPS_API_KEY) is not configured.');
      return;
    }

    let active = true;
    let clickListener = null;
    let dragListener = null;
    const polygons = [];

    loadGoogleMaps(apiKey)
      .then(async (maps) => {
        if (!active || !maps?.importLibrary || !mapRef.current) return;
        const [{ Map, Polygon }, { Geocoder }] = await Promise.all([
          maps.importLibrary('maps'),
          maps.importLibrary('geocoding'),
        ]);
        if (!active || !mapRef.current) return;

        const defaultCenter = JAIPUR_CENTER;
        const map = new Map(mapRef.current, {
          center: defaultCenter,
          zoom: 11,
          streetViewControl: false,
          mapTypeControl: false,
        });

        for (const zone of zones) {
          const poly = new Polygon({
            paths: zone.polygon,
            strokeColor: '#17382f',
            strokeOpacity: 0.75,
            strokeWeight: 1.5,
            fillColor: '#17382f',
            fillOpacity: 0.12,
            clickable: false,
            map,
          });
          polygons.push(poly);
        }

        const geocoder = new Geocoder();
        const marker = new maps.Marker({
          map,
          position: defaultCenter,
          draggable: true,
        });

        mapObjRef.current = map;
        markerRef.current = marker;

        const reverseGeocode = (latLng) => {
          geocoder.geocode({ location: latLng }, (results, status) => {
            if (!active) return;
            if (status === 'OK' && results?.[0]) {
              const res = results[0];
              const lat = res.geometry?.location?.lat();
              const lng = res.geometry?.location?.lng();
              const areaCheck = isWithinJaipurSupplyArea({ lat, lng, zones });
              if (!areaCheck.allowed) {
                setError(areaCheck.message);
                setPicked(null);
                return;
              }
              setError('');
              setPicked({
                address: res.formatted_address || '',
                placeId: res.place_id || '',
                lat,
                lng,
                serviceZone: areaCheck.zone,
                inServiceArea: true,
              });
            } else {
              setError(`Could not resolve an address for that pin (${status}).`);
            }
          });
        };
        reverseGeocodeRef.current = reverseGeocode;

        clickListener = map.addListener('click', (e) => {
          if (!e.latLng) return;
          marker.setPosition(e.latLng);
          setError('');
          reverseGeocode(e.latLng);
        });

        dragListener = marker.addListener('dragend', (e) => {
          if (!e.latLng) return;
          setError('');
          reverseGeocode(e.latLng);
        });

        locateMe(true);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Unable to load Google Maps locator.');
      });

    return () => {
      active = false;
      mapObjRef.current = null;
      markerRef.current = null;
      reverseGeocodeRef.current = null;
      clickListener?.remove?.();
      dragListener?.remove?.();
      polygons.forEach((p) => p.setMap(null));
    };
  }, [open, locateMe]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      className="admin-form"
      title="Locate delivery address"
    >
      <Notice>{error}</Notice>
      <div ref={mapRef} className="map-locator-canvas" />
      <div className="map-locator-footer">
        <div className="muted" style={{ fontSize: '0.88rem' }}>
          {picked
            ? `Selected (${picked.serviceZone?.name || 'Jaipur'}): ${picked.address}`
            : 'Pick a location inside the shaded Jaipur supply zones.'}
        </div>
        <div className="admin-row-actions">
          <button
            type="button"
            className="secondary"
            disabled={locating}
            onClick={() => locateMe(false)}
          >
            {locating ? 'Locating…' : 'My location'}
          </button>
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            disabled={!picked}
            onClick={() => {
              if (!picked) return;
              onPick?.(picked);
              onClose();
            }}
          >
            Use this address
          </button>
        </div>
      </div>
    </Modal>
  );
}
