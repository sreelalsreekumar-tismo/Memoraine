import { createContext } from 'react';
import type { Page } from './api';

/** Lets editor node views (page links) read the page list and open pages without prop drilling. */
export const PagesContext = createContext<{ pages: Page[]; open: (id: number) => void }>({ pages: [], open: () => {} });
