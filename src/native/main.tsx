import '../styles/index.css';
import { textsReady } from '../i18n';
import { startNative } from './start';

void textsReady().then(() => startNative(document.getElementById('root')!));
