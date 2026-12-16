import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { coldlinkApi } from '../api/client.js';
import { DashboardLayout } from '../components/DashboardLayout.jsx';
import { StorageSearchSection } from '../components/StorageSearchSection.jsx';

export function SearchStoragePage() {
  const [searchParams] = useSearchParams();
  const initialLocation = searchParams.get('location') || '';

  const [overview, setOverview] = useState({ facilities: [], availability: [], trucks: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await coldlinkApi.getPublicOverview();
      setOverview(data);
    } catch (err) {
      setError(err.message || 'Failed to load cold storage data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return (
    <DashboardLayout title="Search Cold Storage">
      <StorageSearchSection
        facilities={overview.facilities}
        availability={overview.availability}
        trucks={overview.trucks}
        loading={loading}
        error={error}
        onRetry={loadData}
        onBookingCreated={loadData}
        initialLocation={initialLocation}
        gridColumnsClass="grid-3"
      />
    </DashboardLayout>
  );
}
