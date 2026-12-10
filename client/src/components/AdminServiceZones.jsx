import { useCallback, useEffect, useRef, useState } from 'react';
import { money } from '@fieldwork/shared/rental';
import { JAIPUR_CENTER } from '@fieldwork/shared/serviceAreas';
import { api } from '../services/api.js';
import { loadGoogleMaps } from '../utils/googleMapsLoader.js';
import DataTable from './DataTable.jsx';
import Modal from './Modal.jsx';
import Notice from './Notice.jsx';

const EMPTY_FORM = {
  name: '',
  deliveryFeeRupees: '0',
  isActive: true,
  polygon: [],
};

function formatPolygonText(polygon) {
  return (polygon || []).map((p) => `${p.lat}, ${p.lng}`).join('\n');
}

function parsePolygonText(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [latStr, lngStr] = line.split(/[,\s]+/);
      const lat = Number(latStr);
      const lng = Number(lngStr);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        throw new Error(`Invalid coordinate line: "${line}". Use "lat, lng".`);
      }
      return { lat, lng };
    });
}

export default function AdminServiceZones({ onUnauthorized, canWrite }) {
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingZone, setEditingZone] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [coordText, setCoordText] = useState('');
  const [modalError, setModalError] = useState('');

  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const polygonOverlayRef = useRef(null);
  const pathListenersRef = useRef([]);
  const syncingFromMapRef = useRef(false);
  const hasMapsKey = Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page, limit: 10 });
    api(`/admin/service-zones?${params}`, { signal: controller.signal })
      .then((res) => {
        setData(res);
        setLoading(false);
      })
      .catch((e) => {
        if (e.name !== 'AbortError') {
          setError(e.message);
          setLoading(false);
          if (e.status === 401) onUnauthorized();
        }
      });
    return () => controller.abort();
  }, [page, revision, onUnauthorized]);

  const closeModal = useCallback(() => {
    setModalOpen(false);
    setEditingZone(null);
    setForm(EMPTY_FORM);
    setCoordText('');
    setModalError('');
  }, []);

  function openCreate() {
    setEditingZone(null);
    setForm(EMPTY_FORM);
    setCoordText('');
    setModalError('');
    setModalOpen(true);
  }

  function openEdit(zone) {
    setEditingZone(zone);
    setForm({
      name: zone.name,
      deliveryFeeRupees: String((zone.deliveryFeeCents || 0) / 100),
      isActive: Boolean(zone.isActive),
      polygon: zone.polygon || [],
    });
    setCoordText(formatPolygonText(zone.polygon));
    setModalError('');
    setModalOpen(true);
  }

  const bindPathListeners = useCallback((path) => {
    pathListenersRef.current.forEach((l) => l?.remove?.());
    pathListenersRef.current = [];
    if (!path) return;
    const syncFromPath = () => {
      const nextPoly = path.getArray().map((latLng) => ({
        lat: Number(latLng.lat().toFixed(6)),
        lng: Number(latLng.lng().toFixed(6)),
      }));
      syncingFromMapRef.current = true;
      setForm((prev) => ({ ...prev, polygon: nextPoly }));
      setCoordText(formatPolygonText(nextPoly));
    };
    pathListenersRef.current = [
      path.addListener('set_at', syncFromPath),
      path.addListener('insert_at', syncFromPath),
      path.addListener('remove_at', syncFromPath),
    ];
  }, []);

  // Initialize Google Map polygon drawer when modal opens
  useEffect(() => {
    if (!modalOpen || !hasMapsKey || !mapContainerRef.current) return;
    let active = true;
    let clickListener = null;
    let rightClickListener = null;

    loadGoogleMaps(import.meta.env.VITE_GOOGLE_MAPS_API_KEY)
      .then(async (maps) => {
        if (!active || !maps?.importLibrary || !mapContainerRef.current) return;
        const { Map, Polygon } = await maps.importLibrary('maps');
        if (!active || !mapContainerRef.current) return;

        const firstPt = form.polygon?.[0] || JAIPUR_CENTER;
        const map = new Map(mapContainerRef.current, {
          center: firstPt,
          zoom: 11,
          streetViewControl: false,
          mapTypeControl: false,
        });
        mapRef.current = map;

        // Show other existing zones lightly for reference
        for (const z of data?.items || []) {
          if (editingZone && z._id === editingZone._id) continue;
          new Polygon({
            paths: z.polygon,
            strokeColor: '#5b6962',
            strokeOpacity: 0.45,
            strokeWeight: 1,
            fillColor: '#5b6962',
            fillOpacity: 0.08,
            clickable: false,
            map,
          });
        }

        const activePoly = new Polygon({
          paths: form.polygon || [],
          strokeColor: '#17382f',
          strokeOpacity: 0.9,
          strokeWeight: 2,
          fillColor: '#17382f',
          fillOpacity: 0.2,
          editable: true,
          draggable: true,
          map,
        });
        polygonOverlayRef.current = activePoly;
        bindPathListeners(activePoly.getPath());

        rightClickListener = activePoly.addListener('rightclick', (e) => {
          if (e.vertex == null) return;
          const path = activePoly.getPath();
          if (path.getLength() > 3) {
            path.removeAt(e.vertex);
          }
        });

        clickListener = map.addListener('click', (e) => {
          if (!e.latLng) return;
          const pt = {
            lat: Number(e.latLng.lat().toFixed(6)),
            lng: Number(e.latLng.lng().toFixed(6)),
          };
          setForm((prev) => {
            const nextPoly = [...(prev.polygon || []), pt];
            setCoordText(formatPolygonText(nextPoly));
            return { ...prev, polygon: nextPoly };
          });
        });
      })
      .catch(() => {});

    return () => {
      active = false;
      clickListener?.remove?.();
      rightClickListener?.remove?.();
      pathListenersRef.current.forEach((l) => l?.remove?.());
      pathListenersRef.current = [];
      polygonOverlayRef.current?.setMap(null);
      polygonOverlayRef.current = null;
      mapRef.current = null;
    };
  }, [modalOpen, hasMapsKey, editingZone, bindPathListeners]);

  // Sync polygon overlay when form.polygon updates from clicks, undo/clear, or text edits
  useEffect(() => {
    const poly = polygonOverlayRef.current;
    if (!poly) return;
    if (syncingFromMapRef.current) {
      syncingFromMapRef.current = false;
      return;
    }
    poly.setPath(form.polygon || []);
    bindPathListeners(poly.getPath());
  }, [form.polygon, bindPathListeners]);

  async function saveZone(e) {
    e.preventDefault();
    setModalError('');
    let polygon = form.polygon;
    try {
      polygon = parsePolygonText(coordText);
    } catch (err) {
      setModalError(err.message);
      return;
    }
    if (polygon.length < 3) {
      setModalError(
        'Add at least 3 coordinates (click on the map or enter lat, lng lines).'
      );
      return;
    }
    const feeRupees = Number(form.deliveryFeeRupees || 0);
    if (!Number.isFinite(feeRupees) || feeRupees < 0) {
      setModalError('Delivery fee must be 0 or greater.');
      return;
    }

    setBusy(true);
    try {
      const payload = {
        name: form.name.trim(),
        polygon,
        deliveryFeeCents: Math.round(feeRupees * 100),
        isActive: form.isActive,
      };
      if (editingZone) {
        await api(`/admin/service-zones/${editingZone._id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await api('/admin/service-zones', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      closeModal();
      setRevision((r) => r + 1);
    } catch (err) {
      setModalError(err.message);
      if (err.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(zone) {
    setBusy(true);
    setError('');
    try {
      await api(`/admin/service-zones/${zone._id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !zone.isActive }),
      });
      setRevision((r) => r + 1);
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  async function removeZone(zone) {
    if (!window.confirm(`Delete supply zone "${zone.name}"?`)) return;
    setBusy(true);
    setError('');
    try {
      await api(`/admin/service-zones/${zone._id}`, { method: 'DELETE' });
      setRevision((r) => r + 1);
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-equipment">
      <div className="admin-filter-card">
        <div className="admin-filter-row">
          <p className="muted" style={{ margin: 0 }}>
            Manage Jaipur supply zones. Active zones control Google Places suggestions,
            map pins, and backend booking validation.
          </p>
          {canWrite && (
            <button type="button" onClick={openCreate} disabled={busy}>
              + Add Jaipur zone
            </button>
          )}
        </div>
      </div>

      {!modalOpen && <Notice>{error}</Notice>}

      <Modal
        open={modalOpen}
        onClose={closeModal}
        busy={busy}
        className="admin-form"
        title={editingZone ? `Edit ${editingZone.name}` : 'Add Jaipur supply zone'}
      >
        <form onSubmit={saveZone}>
          <div className="admin-form-grid">
            <label>
              Zone name
              <input
                required
                maxLength={120}
                placeholder="e.g. Tonk Road & Pratap Nagar"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
            </label>
            <label>
              Delivery fee (₹)
              <input
                type="number"
                min="0"
                step="1"
                value={form.deliveryFeeRupees}
                onChange={(e) =>
                  setForm((f) => ({ ...f, deliveryFeeRupees: e.target.value }))
                }
              />
            </label>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              flexDirection: 'row',
            }}
          >
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
            />
            Active supply zone
          </label>

          {hasMapsKey && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  flexWrap: 'wrap',
                }}
              >
                <small className="muted">
                  Click map to add points, or grab &amp; drag any handle to resize (
                  {form.polygon.length} points · right-click a point to remove).
                </small>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="secondary"
                    disabled={!form.polygon.length}
                    onClick={() => {
                      const next = form.polygon.slice(0, -1);
                      setForm((f) => ({ ...f, polygon: next }));
                      setCoordText(formatPolygonText(next));
                    }}
                  >
                    Undo point
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={!form.polygon.length}
                    onClick={() => {
                      setForm((f) => ({ ...f, polygon: [] }));
                      setCoordText('');
                    }}
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div
                ref={mapContainerRef}
                style={{
                  width: '100%',
                  height: '260px',
                  borderRadius: '10px',
                  border: '1px solid #d6e0db',
                }}
              />
            </div>
          )}

          <label>
            Polygon coordinates (lat, lng per line)
            <textarea
              rows={4}
              placeholder={'26.942, 75.765\n26.942, 75.845\n26.885, 75.845'}
              value={coordText}
              onChange={(e) => {
                const val = e.target.value;
                setCoordText(val);
                try {
                  const parsed = parsePolygonText(val);
                  setForm((f) => ({ ...f, polygon: parsed }));
                } catch {
                  // Allow typing intermediate lines
                }
              }}
            />
          </label>

          <Notice>{modalError}</Notice>
          <div className="admin-row-actions">
            <button
              type="button"
              className="secondary"
              onClick={closeModal}
              disabled={busy}
            >
              Cancel
            </button>
            <button disabled={busy}>{busy ? 'Saving…' : 'Save zone'}</button>
          </div>
        </form>
      </Modal>

      <DataTable
        data={data}
        loading={loading}
        loadingMessage="Loading Jaipur supply zones…"
        emptyMessage="No Jaipur supply zones configured."
        page={page}
        pageSize={10}
        onPageChange={setPage}
        columns={[
          {
            label: 'Zone',
            render: (z) => <strong>{z.name}</strong>,
          },
          {
            label: 'Boundary',
            render: (z) => `${z.polygon?.length || 0} points`,
          },
          {
            label: 'Delivery fee',
            render: (z) => (z.deliveryFeeCents > 0 ? money(z.deliveryFeeCents) : 'Free'),
          },
          {
            label: 'Status',
            render: (z) => (
              <span className={`field-badge ${z.isActive ? '' : 'warn'}`}>
                {z.isActive ? 'Active' : 'Paused'}
              </span>
            ),
          },
          ...(canWrite
            ? [
                {
                  label: 'Actions',
                  render: (z) => (
                    <div className="admin-row-actions">
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => openEdit(z)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => toggleActive(z)}
                      >
                        {z.isActive ? 'Pause' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy}
                        onClick={() => removeZone(z)}
                      >
                        Delete
                      </button>
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}
