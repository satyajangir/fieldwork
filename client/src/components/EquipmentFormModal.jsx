import { useEffect, useState } from 'react';
import { categories } from '@fieldwork/shared/rental';
import { api } from '../services/api.js';
import { equipmentImage } from '../utils/equipmentImage.js';
import Dropdown from './Dropdown.jsx';
import Modal from './Modal.jsx';
import Notice from './Notice.jsx';
import MaintenanceDatesField from './MaintenanceDatesField.jsx';

const emptyForm = {
  name: '',
  slug: '',
  category: categories[0],
  dailyRate: '',
  quantity: '1',
  description: '',
  safety: '',
  specsText: '',
  maintenanceDates: [],
};

function specsToText(specs) {
  if (!specs || typeof specs !== 'object') return '';
  return Object.entries(specs)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
}

function parseSpecsText(text) {
  const result = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf(':');
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim();
    if (key && val) result[key] = val;
  }
  return result;
}

function itemToForm(item) {
  if (!item) return emptyForm;
  return {
    name: item.name || '',
    slug: item.slug || '',
    category: item.category || categories[0],
    dailyRate: item.dailyRateCents ? String(item.dailyRateCents / 100) : '',
    quantity: String(item.quantity ?? 1),
    description: item.description || '',
    safety: item.safety || '',
    specsText: specsToText(item.specs),
    maintenanceDates: [...(item.maintenanceDates || [])].sort(),
  };
}

export default function EquipmentFormModal({
  open,
  editingItem,
  onClose,
  onSaved,
  onUnauthorized,
}) {
  const [form, setForm] = useState(emptyForm);
  const [imageFile, setImageFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm(itemToForm(editingItem));
    setImageFile(null);
    setPreviewUrl(editingItem ? equipmentImage(editingItem) || '' : '');
    setError('');
  }, [open, editingItem]);

  useEffect(() => {
    if (!imageFile) return;
    const url = URL.createObjectURL(imageFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const rateCents = Math.round(Number(form.dailyRate) * 100);
      if (!Number.isFinite(rateCents) || rateCents < 1) {
        throw new Error('Enter a valid daily rate in ₹.');
      }
      const body = new FormData();
      body.append('name', form.name.trim());
      if (form.slug.trim()) body.append('slug', form.slug.trim());
      body.append('category', form.category);
      body.append('dailyRateCents', String(rateCents));
      body.append('quantity', String(form.quantity || 1));
      body.append('description', form.description.trim());
      body.append('safety', form.safety.trim());
      body.append('specs', JSON.stringify(parseSpecsText(form.specsText)));
      body.append('maintenanceDates', JSON.stringify(form.maintenanceDates));
      if (imageFile) body.append('image', imageFile);

      if (editingItem) {
        await api(`/admin/equipment/${editingItem._id}`, { method: 'PATCH', body });
      } else {
        await api('/admin/equipment', { method: 'POST', body });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onUnauthorized();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      className="admin-form"
      titleId="equipment-modal-title"
      title={editingItem ? 'Edit equipment' : 'New equipment'}
    >
      <form onSubmit={handleSubmit}>
        <Notice>{error}</Notice>
        <div className="admin-form-grid">
          <label>
            Name *
            <input
              required
              autoFocus
              maxLength={120}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </label>
          <label>
            Slug <small>(optional, auto-generated from name)</small>
            <input
              maxLength={80}
              placeholder="e.g. concrete-saw"
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value })}
            />
          </label>
          <div className="admin-modal-dropdown">
            <span className="category-dropdown-label" id="modal-category-label">
              Category *
            </span>
            <Dropdown
              value={form.category}
              ariaLabelledBy="modal-category-label"
              options={categories.map((c) => ({ value: c, label: c }))}
              onChange={(c) => setForm({ ...form, category: c })}
            />
          </div>
          <label>
            Daily rate (₹) *
            <input
              required
              type="number"
              min="1"
              step="0.01"
              value={form.dailyRate}
              onChange={(e) => setForm({ ...form, dailyRate: e.target.value })}
            />
          </label>
          <label>
            Stock quantity *
            <input
              required
              type="number"
              min="1"
              max="1000"
              step="1"
              value={form.quantity}
              onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            />
          </label>
          <MaintenanceDatesField
            dates={form.maintenanceDates}
            onChange={(maintenanceDates) => setForm({ ...form, maintenanceDates })}
          />
          <label className="span-2">
            Description
            <textarea
              rows={3}
              maxLength={1000}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </label>
          <label className="span-2">
            Safety notes
            <textarea
              rows={2}
              maxLength={1000}
              value={form.safety}
              onChange={(e) => setForm({ ...form, safety: e.target.value })}
            />
          </label>
          <label>
            Specifications <small>(one per line: Key: Value)</small>
            <textarea
              rows={4}
              placeholder={'Power: 1,700 W\nWeight: 16 kg'}
              value={form.specsText}
              onChange={(e) => setForm({ ...form, specsText: e.target.value })}
            />
          </label>
          <div className="image-upload-field">
            <label>
              Equipment image <small>(JPEG, PNG, WebP, GIF · max 5 MB)</small>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => setImageFile(e.target.files?.[0] || null)}
              />
            </label>
            {previewUrl && (
              <img className="admin-image-preview" src={previewUrl} alt="Preview" />
            )}
          </div>
        </div>
        <div className="admin-form-actions">
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" disabled={busy}>
            {busy ? 'Saving…' : editingItem ? 'Save changes' : 'Create equipment'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
