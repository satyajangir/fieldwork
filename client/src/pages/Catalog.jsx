import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { categories, rentalDays, today } from '@fieldwork/shared/rental';
import { api } from '../services/api.js';
import Dropdown from '../components/Dropdown.jsx';
import Notice from '../components/Notice.jsx';
import Pager from '../components/Pager.jsx';
import PillGroup from '../components/PillGroup.jsx';
import DateRangeInputs from '../components/DateRangeInputs.jsx';
import SearchInput from '../components/SearchInput.jsx';
import EquipmentCard from '../components/EquipmentCard.jsx';

export default function Catalog() {
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get('q') || '';
  const category = searchParams.get('category') || '';
  const startDate = searchParams.get('startDate') || '';
  const endDate = searchParams.get('endDate') || '';
  const minRating = searchParams.get('minRating') || '';
  const sort = searchParams.get('sort') || 'name_asc';
  const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);

  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);

  function updateFilters(patch) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, val] of Object.entries(patch)) {
          if (
            val === '' ||
            val == null ||
            (key === 'sort' && val === 'name_asc') ||
            (key === 'page' && Number(val) <= 1)
          ) {
            next.delete(key);
          } else {
            next.set(key, String(val));
          }
        }
        return next;
      },
      { replace: true }
    );
  }

  let dateRangeError = '';
  let hasValidRange = false;
  if (startDate && endDate) {
    try {
      rentalDays(startDate, endDate);
      hasValidRange = true;
    } catch (e) {
      dateRangeError = e.message;
    }
  } else if (startDate || endDate) {
    dateRangeError = 'Select both start and end dates to filter by availability.';
  }

  useEffect(() => {
    if (dateRangeError) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setError('');
    setLoading(true);
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q, page });
      if (category) params.set('category', category);
      if (minRating) params.set('minRating', minRating);
      if (sort && sort !== 'name_asc') params.set('sort', sort);
      if (hasValidRange) {
        params.set('startDate', startDate);
        params.set('endDate', endDate);
        params.set('availableOnly', 'true');
      }
      api(`/equipment?${params}`, { signal: controller.signal })
        .then((res) => {
          setData(res);
          setLoading(false);
        })
        .catch((e) => {
          if (e.name !== 'AbortError') {
            setError(e.message);
            setLoading(false);
          }
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    q,
    category,
    minRating,
    page,
    startDate,
    endDate,
    sort,
    hasValidRange,
    dateRangeError,
  ]);

  const categoryOptions = ['', ...categories].map((c) => ({
    value: c,
    label: c || 'All equipment',
  }));

  function handleCategoryChange(c) {
    updateFilters({ category: c, page: 1 });
  }

  return (
    <>
      <section className="hero">
        <div>
          <p className="eyebrow">GOOD EQUIPMENT. GREAT WORK.</p>
          <h1>
            Big plans.
            <br />
            The right tools.
          </h1>
          <p>
            Dependable equipment for the work ahead.
            <br />
            Find your machine. Pick your dates. Get to work.
          </p>
          <a className="button yellow" href="#catalog">
            Explore equipment
          </a>
        </div>
        <img src="/equipment/excavator.svg" alt="Illustration of a compact excavator" />
        <div className="hero-foot">
          Built for contractors <span>Clear daily pricing · Flexible rental dates</span>
        </div>
      </section>
      <section id="catalog">
        <div className="section-heading">
          <div>
            <p className="eyebrow">YOUR NEXT JOB STARTS HERE</p>
            <h2>Find your equipment</h2>
          </div>
        </div>
        <PillGroup
          className="pills"
          ariaLabel="Equipment categories"
          value={category}
          options={categoryOptions}
          onChange={handleCategoryChange}
        />
        <div className="category-dropdown">
          <span className="category-dropdown-label" id="category-dropdown-label">
            Category
          </span>
          <Dropdown
            value={category}
            options={categoryOptions}
            ariaLabelledBy="category-dropdown-label"
            onChange={handleCategoryChange}
          />
        </div>
        <Notice>{dateRangeError || error}</Notice>
        <div className="admin-filter-card catalog-filter-card">
          <div className="admin-filter-row">
            <SearchInput
              className="admin-search"
              ariaLabel="Search equipment"
              placeholder="Search generator, hammer, 7000W…"
              value={q}
              onChange={(val) => updateFilters({ q: val, page: 1 })}
            />
            <DateRangeInputs
              className="admin-date-range"
              startLabel=""
              endLabel=""
              startAriaLabel="Start date"
              endAriaLabel="End date"
              startPlaceholder="Start date"
              endPlaceholder="End date"
              startDate={startDate}
              endDate={endDate}
              minStart={today()}
              minEnd={startDate || today()}
              clearClassName="secondary admin-clear-btn"
              onStartChange={(val) => updateFilters({ startDate: val, page: 1 })}
              onEndChange={(val) => updateFilters({ endDate: val, page: 1 })}
              onClear={() => updateFilters({ startDate: '', endDate: '', page: 1 })}
            >
              <div className="sort-control">
                <Dropdown
                  value={minRating}
                  ariaLabel="Filter by minimum rating"
                  options={[
                    { value: '', label: 'All ratings' },
                    { value: '5', label: '5 ★' },
                    { value: '4', label: '4 ★ & up' },
                    { value: '3', label: '3 ★ & up' },
                    { value: '2', label: '2 ★ & up' },
                    { value: '1', label: '1 ★ & up' },
                  ]}
                  onChange={(val) => updateFilters({ minRating: val, page: 1 })}
                />
              </div>
              <div className="sort-control">
                <Dropdown
                  value={sort}
                  ariaLabel="Sort equipment"
                  options={[
                    { value: 'name_asc', label: 'Name: A–Z' },
                    { value: 'rate_asc', label: 'Daily rate: Low → High' },
                    { value: 'rate_desc', label: 'Daily rate: High → Low' },
                  ]}
                  onChange={(val) => updateFilters({ sort: val, page: 1 })}
                />
              </div>
            </DateRangeInputs>
          </div>
        </div>
        {!data && !error && <p role="status">Loading equipment…</p>}
        {data && (
          <>
            <p className="muted">
              {data.total} machines & tools ·{' '}
              {hasValidRange
                ? `Available for ${startDate} to ${endDate} (UTC)`
                : 'Availability shown for today (UTC)'}
            </p>
            <div className={loading ? 'grid is-loading' : 'grid'}>
              {data.items.map((item) => (
                <EquipmentCard
                  key={item._id}
                  item={item}
                  startDate={hasValidRange ? startDate : ''}
                  endDate={hasValidRange ? endDate : ''}
                />
              ))}
            </div>
            {!data.items.length && (
              <div className="empty">
                <h3>No matching equipment</h3>
                <p>Try a different keyword or category.</p>
              </div>
            )}
            <Pager
              page={page}
              total={data.total}
              size={12}
              onChange={(p) => updateFilters({ page: p })}
            />
          </>
        )}
      </section>
    </>
  );
}
