/**
 * Runs a program with no network and no more than so much of everything: bun src/files/cage.ts <megabytes> <seconds> <megabytes of a file> <program> <arguments…>
 * It becomes that program, which keeps the rules for good and hands them on to all it starts. The kernel holds it to them, whatever a file makes it do. On Linux only: elsewhere it runs as it is.
 */
import { dlopen, ptr } from "bun:ffi";

const [memory, seconds, file, program = "", ...args] = process.argv.slice(2);
if (process.platform !== "linux") process.exit(await Bun.spawn([program, ...args], { env: {}, stdio: ["ignore", "inherit", "inherit"] }).exited);

const { symbols: libc } = dlopen("libc.so.6", {
  prctl: { args: ["i32", "u64", "u64", "u64", "u64"], returns: "i32" },
  setrlimit: { args: ["i32", "ptr"], returns: "i32" },
  execve: { args: ["ptr", "ptr", "ptr"], returns: "i32" },
});
const must = (done: number, what: string) => {
  if (done !== 0) throw new Error(`cage: ${what} was refused`); // then nothing runs at all
};

const DATA = 2, CPU = 0, FSIZE = 1, CORE = 4;

// A filter for what it asks the kernel (seccomp): no sockets of any kind, no new ring for asking behind its back, no look into another program, and nothing in the other machine's numbers.
const { arch, calls } = {
  x64: { arch: 0xc000003e, calls: [41, 42, 53, 49, 288, 43, 425, 101, 310, 311] },
  arm64: { arch: 0xc00000b7, calls: [198, 203, 199, 200, 242, 202, 425, 117, 270, 271] },
}[process.arch as "x64" | "arm64"]; // socket, connect, socketpair, bind, accept4, accept, io_uring_setup, ptrace, process_vm_readv and _writev
const LOAD = 0x20, EQUAL = 0x15, AT_LEAST = 0x35, RETURN = 0x06, ALLOW = 0x7fff0000, REFUSE = 0x00050000 | 1, KILL = 0x80000000;
const rules: [code: number, yes: number, no: number, k: number][] = [
  [LOAD, 0, 0, 4], [EQUAL, 1, 0, arch], [RETURN, 0, 0, KILL],
  [LOAD, 0, 0, 0], [AT_LEAST, 0, 1, 0x40000000], [RETURN, 0, 0, KILL],
  ...calls.flatMap((call): [number, number, number, number][] => [[EQUAL, 0, 1, call], [RETURN, 0, 0, REFUSE]]),
  [RETURN, 0, 0, ALLOW],
];
const filter = new DataView(new ArrayBuffer(rules.length * 8));
rules.forEach(([code, yes, no, k], i) => (filter.setUint16(i * 8, code, true), filter.setUint8(i * 8 + 2, yes), filter.setUint8(i * 8 + 3, no), filter.setUint32(i * 8 + 4, k, true)));
const whole = new DataView(new ArrayBuffer(16));
whole.setUint16(0, rules.length, true);
whole.setBigUint64(8, BigInt(ptr(filter)), true);

const words = [program, ...args].map((word) => Buffer.from(`${word}\0`));
const list = new BigUint64Array([...words.map((word) => BigInt(ptr(word))), 0n]), nothing = new BigUint64Array([0n]);
const NO_NEW_PRIVILEGES = 38, SECCOMP = 22, FILTER = 2;
must(libc.prctl(NO_NEW_PRIVILEGES, 1, 0, 0, 0), "to keep its rights");
must(libc.prctl(SECCOMP, FILTER, ptr(whole), 0, 0), "the filter");
// Last, as this program itself may already have more than it leaves to the other.
for (const [of, most] of [[DATA, Number(memory) * 1024 * 1024], [CPU, Number(seconds)], [FSIZE, Number(file) * 1024 * 1024], [CORE, 0]] as const) must(libc.setrlimit(of, ptr(new BigUint64Array([BigInt(most), BigInt(most)]))), `limit ${of}`);
libc.execve(ptr(words[0]!), ptr(list), ptr(nothing));
throw new Error(`cage: ${program} did not start`); // had it, this would be that program by now
