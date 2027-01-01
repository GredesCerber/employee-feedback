import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { readStoredLocale } from '../src/i18n/locale';
import DemoApp from './app/DemoApp';
import { demoFetch } from './app/network';
import { installStorage } from './app/storage';
import { createDemoServer } from './server/server';

const { local, session } = installStorage();
// Казахских текстов обращений в наборе нет: при казахском интерфейсе данные русские, как в обычной программе.
const server = createDemoServer(local, () => readStoredLocale() === 'en' ? 'en' : 'ru');
window.fetch = demoFetch(server);

createRoot(document.getElementById('root')!).render(<StrictMode><DemoApp server={server} local={local} session={session} /></StrictMode>);
