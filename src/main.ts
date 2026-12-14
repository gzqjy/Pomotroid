import './ui/styles.css';
import { mountPomodoroApp } from './ui/app';

const rootElement = document.getElementById('app');

if (rootElement) {
  mountPomodoroApp(rootElement);
}
