import 'fake-indexeddb/auto';
import { afterEach } from 'vitest';
import { resetApiAvailability } from '@/lib/apiClient';

// The API client remembers "no API here" for the page's life; every test starts fresh.
afterEach(() => { resetApiAvailability(); });
