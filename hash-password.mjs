import { makeCredential } from './shared.mjs';

try {
  let password = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    password += chunk;
    if (Buffer.byteLength(password) > 1026) throw new Error('Password troppo lunga.');
  }
  console.log(await makeCredential(process.argv[2], password.replace(/\r?\n$/, '')));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
