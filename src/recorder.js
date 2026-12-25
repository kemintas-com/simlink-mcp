#!/usr/bin/env node
import { control } from './control.js';

control(process.argv.slice(2)).catch(() => {
  console.error('Recorder operation failed. Check --help, status, local storage and Windows Startup access.');
  process.exitCode = 1;
});
