import { bookedDates } from '@fieldwork/shared/rental';
import bcrypt from 'bcryptjs';
import readline from 'node:readline';
if (!process.stdin.isTTY) throw new Error('Run in an interactive terminal.');
process.stdout.write('New admin password (12–72 UTF-8 bytes; input hidden): ');
readline.emitKeypressEvents(process.stdin);
process.stdin.setRawMode(true);
let password = '';
process.stdin.on('keypress', async (str, key) => {
  if (key.ctrl && key.name === 'c') process.exit(1);
  if (key.name === 'return') {
    process.stdin.setRawMode(false);
    process.stdin.pause();
    if (Buffer.byteLength(password) < 12 || Buffer.byteLength(password) > 72) {
      console.error('\nUse 12–72 UTF-8 bytes.');
      process.exit(1);
    }
    console.log(`\nADMIN_PASSWORD_HASH='${await bcrypt.hash(password, 12)}'`);
  } else if (key.name === 'backspace') password = [...password].slice(0, -1).join('');
  else if (str && !key.ctrl && !key.meta) password += str;
});
