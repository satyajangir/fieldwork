import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { findJaipurSupplyZone } from '@fieldwork/shared/serviceAreas';
import AddressAutocomplete from './AddressAutocomplete.jsx';
import { api } from '../services/api.js';

const storageKey = 'fieldwork.delivery-site';

function savedSite() {
  try {
    const site = JSON.parse(sessionStorage.getItem(storageKey));
    if (
      typeof site?.address === 'string' &&
      site.address.trim() &&
      Number.isFinite(site.lat) &&
      Number.isFinite(site.lng)
    )
      return site;
  } catch {
    // The address can still be used for this visit if storage is unavailable.
  }
  return null;
}

export default function ServiceAreaGate() {
  const [candidate, setCandidate] = useState(savedSite);
  const [address, setAddress] = useState(candidate?.address || '');
  const [site, setSite] = useState(null);
  const [message, setMessage] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');

  useEffect(() => {
    if (!candidate) return;
    const controller = new AbortController();
    api('/service-zones', { signal: controller.signal })
      .then(({ items }) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(items)) throw new Error('Invalid delivery zone response.');
        const zone = findJaipurSupplyZone(candidate.lat, candidate.lng, items);
        if (!zone) {
          setMessage(
            'We do not deliver to this address. Please choose another job site.'
          );
          setCandidate(null);
          return;
        }
        const verified = { ...candidate, zoneName: zone.name };
        setSite(verified);
        try {
          sessionStorage.setItem(storageKey, JSON.stringify(verified));
        } catch {}
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setMessage('Coverage could not be checked. Select the address again to retry.');
          setCandidate(null);
        }
      });
    return () => controller.abort();
  }, [candidate]);

  function changeAddress(value) {
    setSite(null);
    setCandidate(null);
    setMessage('');
    setAddress(value);
    setLatitude('');
    setLongitude('');
    try {
      sessionStorage.removeItem(storageKey);
    } catch {}
  }

  if (site)
    return (
      <>
        <div className="delivery-site-bar">
          <span>
            Delivery to <strong>{site.address}</strong> · {site.zoneName}
          </span>
          <button className="secondary" onClick={() => changeAddress(site.address)}>
            Change address
          </button>
        </div>
        <Outlet context={site} />
      </>
    );

  return (
    <section className="service-area-gate">
      <h1>Where should we deliver?</h1>
      <p>Select your job-site address to check delivery coverage and view equipment.</p>
      <AddressAutocomplete
        value={address}
        onChange={changeAddress}
        onSelect={(place) => {
          setAddress(place.address);
          setMessage('');
          setCandidate({
            address: place.address,
            placeId: place.placeId || '',
            lat: place.lat,
            lng: place.lng,
          });
        }}
      />
      <details open={import.meta.env.VITE_GOOGLE_MAPS_API_KEY ? undefined : true}>
        <summary>Enter site coordinates manually</summary>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!address.trim()) {
              setMessage('Enter the delivery address first.');
              return;
            }
            setMessage('');
            setCandidate({
              address: address.trim(),
              placeId: '',
              lat: Number(latitude),
              lng: Number(longitude),
            });
          }}
        >
          {import.meta.env.VITE_GOOGLE_MAPS_API_KEY && (
            <label>
              Job-site address
              <input
                required
                maxLength={300}
                value={address}
                onChange={(event) => changeAddress(event.target.value)}
              />
            </label>
          )}
          <label>
            Site latitude
            <input
              type="number"
              step="any"
              min="-90"
              max="90"
              required
              value={latitude}
              onChange={(e) => {
                setCandidate(null);
                setLatitude(e.target.value);
              }}
            />
          </label>
          <label>
            Site longitude
            <input
              type="number"
              step="any"
              min="-180"
              max="180"
              required
              value={longitude}
              onChange={(e) => {
                setCandidate(null);
                setLongitude(e.target.value);
              }}
            />
          </label>
          <button disabled={Boolean(candidate)}>Check delivery area</button>
        </form>
      </details>
      {candidate && <p role="status">Checking delivery coverage…</p>}
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
