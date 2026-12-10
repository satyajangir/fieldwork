import { useEffect, useRef, useState } from 'react';
import {
  JAIPUR_BOUNDS,
  JAIPUR_CENTER,
  JAIPUR_SUPPLY_ZONES,
  findJaipurSupplyZone,
  isWithinJaipurSupplyArea,
} from '@fieldwork/shared/serviceAreas';
import { api } from '../services/api.js';
import GoogleLocatorModal from './GoogleLocatorModal.jsx';
import { loadGoogleMaps } from '../utils/googleMapsLoader.js';

export default function AddressAutocomplete({
  value,
  onChange,
  onSelect,
  name = 'address',
  required = false,
  maxLength = 300,
  placeholder = 'Start typing delivery address…',
}) {
  const containerRef = useRef(null);
  const elementRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const onSelectRef = useRef(onSelect);
  const hasKey = Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);
  const [widgetReady, setWidgetReady] = useState(false);
  const [locatorOpen, setLocatorOpen] = useState(false);
  const [areaFeedback, setAreaFeedback] = useState(null);
  const [zones, setZones] = useState(JAIPUR_SUPPLY_ZONES);
  const zonesRef = useRef(zones);
  zonesRef.current = zones;

  useEffect(() => {
    let active = true;
    api('/service-zones')
      .then((res) => {
        if (active && Array.isArray(res?.items)) setZones(res.items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  onChangeRef.current = onChange;
  onSelectRef.current = onSelect;

  useEffect(() => {
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
    if (!apiKey || !containerRef.current) {
      setWidgetReady(false);
      return;
    }

    let active = true;
    let placeElement = null;

    loadGoogleMaps(apiKey)
      .then(async (maps) => {
        if (!active || !maps?.importLibrary || !containerRef.current) return;
        const { PlaceAutocompleteElement } = await maps.importLibrary('places');
        if (!active || !PlaceAutocompleteElement || !containerRef.current) {
          setWidgetReady(false);
          return;
        }

        placeElement = new PlaceAutocompleteElement({
          includedRegionCodes: ['in'],
          locationRestriction: JAIPUR_BOUNDS,
        });
        placeElement.setAttribute('placeholder', placeholder);
        if (value) placeElement.value = value;

        if (
          typeof navigator !== 'undefined' &&
          navigator.geolocation &&
          window.isSecureContext
        ) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              if (!active || !placeElement) return;
              const inJaipur = findJaipurSupplyZone(
                pos.coords.latitude,
                pos.coords.longitude,
                zonesRef.current
              );
              const center = inJaipur
                ? { lat: pos.coords.latitude, lng: pos.coords.longitude }
                : JAIPUR_CENTER;
              placeElement.locationBias = { center, radius: 25000 };
            },
            () => {
              // Ignore geolocation errors; locationRestriction scopes results to Jaipur.
            },
            { enableHighAccuracy: false, timeout: 5000, maximumAge: 300000 }
          );
        }

        const handleSelect = async (event) => {
          const prediction = event.placePrediction;
          if (!prediction) return;
          const place = prediction.toPlace();
          await place.fetchFields({
            fields: ['formattedAddress', 'id', 'location', 'addressComponents'],
          });
          const formatted = place.formattedAddress || placeElement.value || '';
          const lat = place.location?.lat();
          const lng = place.location?.lng();
          const check = isWithinJaipurSupplyArea({
            lat,
            lng,
            zones: zonesRef.current,
          });
          setAreaFeedback(
            check.allowed
              ? { ok: true, text: `Supply zone: ${check.zone.name}` }
              : { ok: false, text: check.message }
          );
          onChangeRef.current?.(formatted);
          onSelectRef.current?.({
            address: formatted,
            placeId: place.id || '',
            lat,
            lng,
            serviceZone: check.zone,
            inServiceArea: check.allowed,
          });
        };

        const handleInput = () => {
          setAreaFeedback(null);
          onChangeRef.current?.(placeElement.value || '');
        };

        placeElement.addEventListener('gmp-select', handleSelect);
        placeElement.addEventListener('input', handleInput);

        containerRef.current.innerHTML = '';
        containerRef.current.appendChild(placeElement);
        elementRef.current = placeElement;
        setWidgetReady(true);
      })
      .catch(() => {
        if (active) setWidgetReady(false);
      });

    return () => {
      active = false;
      setWidgetReady(false);
      if (placeElement && containerRef.current?.contains(placeElement)) {
        containerRef.current.removeChild(placeElement);
      }
      elementRef.current = null;
    };
  }, [placeholder]);

  useEffect(() => {
    if (elementRef.current && elementRef.current.value !== value) {
      elementRef.current.value = value || '';
    }
  }, [value]);

  return (
    <div className="address-autocomplete">
      <div className="address-input-row">
        {!widgetReady && (
          <input
            name={name}
            type="text"
            required={required}
            maxLength={maxLength}
            placeholder={placeholder}
            value={value}
            onChange={(e) => onChange?.(e.target.value)}
            autoComplete="street-address"
          />
        )}
        <div
          ref={containerRef}
          className="address-widget-wrap"
          style={{ display: widgetReady ? 'block' : 'none' }}
        />
        {hasKey && (
          <button
            type="button"
            className="secondary address-locate-btn"
            onClick={() => setLocatorOpen(true)}
          >
            Locate
          </button>
        )}
      </div>
      {widgetReady && <input type="hidden" name={name} value={value} />}
      {areaFeedback && (
        <small
          style={{
            display: 'block',
            marginTop: '6px',
            color: areaFeedback.ok ? '#1d5e43' : '#9e2a2b',
            fontWeight: 550,
          }}
        >
          {areaFeedback.text}
        </small>
      )}
      {hasKey && (
        <GoogleLocatorModal
          open={locatorOpen}
          zones={zones}
          onClose={() => setLocatorOpen(false)}
          onPick={(place) => {
            const check = isWithinJaipurSupplyArea({
              lat: place.lat,
              lng: place.lng,
              zones: zonesRef.current,
            });
            setAreaFeedback(
              check.allowed
                ? { ok: true, text: `Supply zone: ${check.zone.name}` }
                : { ok: false, text: check.message }
            );
            onChange?.(place.address);
            onSelect?.({
              ...place,
              serviceZone: check.zone,
              inServiceArea: check.allowed,
            });
          }}
        />
      )}
    </div>
  );
}
