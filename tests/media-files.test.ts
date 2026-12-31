import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Desk } from "../src/files/desk";
import { Unfit, fitted, make } from "../src/files/make";
import { Bucket } from "../src/files/store";
import { KEYS, bucket } from "../scripts/local/bucket";
import { freePorts } from "../scripts/local/several";
import { PIECE, kindOf } from "../src/shared/media";
import { Media } from "../src/worker/media";
import { table, viewer } from "./database";

/** What the program that keeps people's pictures and videos does with real files, made here by ffmpeg. */
let at = "", made = 0;
const SECRET = "Ana Popescu 46.7712N 23.6236E";
const ffmpeg = (...args: string[]) => {
  const { exitCode, stderr } = Bun.spawnSync(["ffmpeg", "-nostdin", "-v", "error", "-y", ...args]);
  if (exitCode) throw new Error(stderr.toString());
};
const has = async (file: string, words: string) => Buffer.from(await Bun.file(file).arrayBuffer()).includes(words);
const probe = (file: string) => JSON.parse(Bun.spawnSync(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", file]).stdout.toString()) as { format: { tags?: object; duration: string; bit_rate: string }; streams: { codec_name: string; codec_type: string; width: number; height: number; pix_fmt: string; color_transfer?: string }[] };
const out = () => join(at, `out-${++made}`);

/** A JPEG as a phone writes it: "turn me", and who took it, and where. */
async function phonePicture(name: string) {
  ffmpeg("-f", "lavfi", "-i", "testsrc2=s=2000x1000:d=0.04", "-frames:v", "1", join(at, "plain.jpg"));
  const plain = Buffer.from(await Bun.file(join(at, "plain.jpg")).arrayBuffer());
  const words = Buffer.from(`${SECRET}\0`);
  const tiff = Buffer.concat([Buffer.from("MM\0*\0\0\0\x08", "latin1"), Buffer.from([0, 2, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 1, 0x3b, 0, 2, 0, 0, 0, words.length, 0, 0, 0, 38, 0, 0, 0, 0]), words]);
  const exif = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]), size = exif.length + 2;
  await Bun.write(join(at, name), Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xe1, size >> 8, size & 255]), exif, plain.subarray(2)]));
  return join(at, name);
}
/** A video as an iPhone writes it: HEVC, bright colours, its index at the end, and who made it and where. */
const phoneFilm = (name: string, seconds = 2, size = "1920x1080") => (ffmpeg(
  "-f", "lavfi", "-i", `testsrc2=s=${size}:r=60:d=${seconds}`, "-f", "lavfi", "-i", `sine=d=${seconds}`, "-pix_fmt", "yuv420p10le", "-c:v", "libx265", "-preset", "ultrafast", "-x265-params", "log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc",
  "-color_primaries", "bt2020", "-color_trc", "arib-std-b67", "-colorspace", "bt2020nc", "-tag:v", "hvc1", "-c:a", "aac", "-metadata", `artist=${SECRET}`, "-metadata", "location=+46.7712+023.6236/", "-metadata:s:v", `title=${SECRET}`, "-movflags", "use_metadata_tags", join(at, name)), join(at, name));

beforeAll(async () => void (at = await mkdtemp(join(tmpdir(), "media-"))));
afterAll(() => rm(at, { recursive: true, force: true }));

describe("a picture", () => {
  test("is made in two sizes, the right way up, with nothing about who took it or where", async () => {
    const file = await phonePicture("phone.jpg"), to = out();
    expect(await has(file, SECRET)).toBe(true);
    expect(await make(file, to)).toMatchObject({ kind: "picture", width: 800, height: 1600 });
    expect((await readdir(to)).sort()).toEqual(["large.webp", "small.webp"]);
    for (const name of ["large.webp", "small.webp"]) for (const words of [SECRET, "EXIF", "XMP "]) expect(await has(join(to, name), words)).toBe(false);
    expect(await new Bun.Image(join(to, "small.webp")).metadata()).toMatchObject({ width: 400, height: 800, format: "webp" });
  });

  test("may be a PNG, a WebP or a GIF, whatever it is called", async () => {
    for (const [format, codec] of [["image2", "png"], ["webp", "libwebp"], ["gif", "gif"]] as const) {
      const file = join(at, `${codec}.txt`);
      ffmpeg("-f", "lavfi", "-i", "testsrc2=s=300x200:d=0.04", "-frames:v", "1", "-c:v", codec, "-f", format, file);
      expect(await make(file, out())).toMatchObject({ kind: "picture", width: 300, height: 200 });
    }
  });
});

describe("a video", () => {
  test("from a phone plays everywhere and starts before it is all there, with nothing about who made it or where", async () => {
    const file = phoneFilm("phone.mov"), to = out(), told: number[] = [];
    expect(await has(file, SECRET)).toBe(true);
    const facts = await make(file, to, (done) => told.push(done));
    expect(facts).toMatchObject({ kind: "video", width: 1280, height: 720, sound: true });
    expect(facts.seconds).toBeCloseTo(2, 0);
    expect((await readdir(to)).sort()).toEqual(["large.mp4", "poster.webp", "small.mp4"]);
    for (const [name, width] of [["large.mp4", 1280], ["small.mp4", 640]] as const) {
      const { streams } = probe(join(to, name));
      expect(streams.map((s) => s.codec_name).sort()).toEqual(["aac", "h264"]);
      expect(streams.find((s) => s.codec_type === "video")).toMatchObject({ width, pix_fmt: "yuv420p", color_transfer: "bt709" });
      const start = Buffer.from(await Bun.file(join(to, name)).arrayBuffer());
      expect(start.indexOf("moov")).toBeLessThan(start.indexOf("mdat"));
      for (const words of [SECRET, "46.7712", "location"]) expect(await has(join(to, name), words)).toBe(false);
    }
    // The first may be exactly 0 on a busy machine: it shows as 0%, as before anything is said.
    expect(told.every((n, i) => n >= 0 && n < 1 && n >= (told[i - 1] ?? 0))).toBe(true);
  }, 60_000);

  test("held upright stays upright, one with no sound is taken, and WebM too", async () => {
    const file = join(at, "lying.mp4"), upright = join(at, "upright.mp4");
    ffmpeg("-f", "lavfi", "-i", "testsrc2=s=640x360:d=1", file);
    ffmpeg("-display_rotation", "90", "-i", file, "-c", "copy", upright);
    expect(await make(upright, out())).toMatchObject({ width: 360, height: 640, sound: false });
    const web = join(at, "web.webm");
    ffmpeg("-i", file, "-c:v", "libvpx", web);
    expect(await make(web, out())).toMatchObject({ kind: "video", width: 640, height: 360 });
    // With words under it and a clock, as from a camera or a film: both stay behind.
    const words = join(at, "words.srt"), film = join(at, "words.mov");
    await Bun.write(words, `1\n00:00:00,000 --> 00:00:01,000\n${SECRET}\n`);
    ffmpeg("-i", file, "-i", words, "-c:v", "copy", "-c:s", "mov_text", "-timecode", "01:00:00:00", film);
    expect(probe(film).streams.map((s) => s.codec_type).sort()).toEqual(["data", "subtitle", "video"]);
    const seen = out();
    expect(await make(film, seen)).toMatchObject({ kind: "video", width: 640 });
    expect(probe(join(seen, "large.mp4")).streams.map((s) => s.codec_type)).toEqual(["video"]);
    expect(await has(join(seen, "large.mp4"), SECRET)).toBe(false);
    // Recorded in a browser, it does not say how long it is.
    const live = join(at, "live.webm");
    await Bun.write(live, Bun.spawnSync(["ffmpeg", "-v", "error", "-i", web, "-c", "copy", "-f", "webm", "-live", "1", "pipe:1"]).stdout);
    expect(probe(live).format.duration).toBeUndefined();
    expect((await make(live, out())).seconds).toBeCloseTo(1, 0);
  }, 60_000);

  test("keeps within its box at any size", () => {
    for (const [w, h] of [[1920, 1080], [1080, 1920], [3840, 2160], [101, 51], [4096, 100], [2, 2]] as const) {
      const [a, b] = fitted(w, h, 1280);
      expect([a % 2, b % 2]).toEqual([0, 0]);
      expect(Math.max(a, b)).toBeLessThanOrEqual(Math.max(1280, 2));
      expect(a).toBeLessThanOrEqual(w + 1);
    }
  });

  test("that takes too much memory or time is given up", async () => {
    const file = phoneFilm("heavy.mov", 4);
    await expect(make(file, out(), undefined, { minutes: 25, megabytes: 60, disk: 400, threads: 1 })).rejects.toThrow(Unfit);
    await expect(make(file, out(), undefined, { minutes: 0.02, megabytes: 900, disk: 400, threads: 1 })).rejects.toMatchObject({ why: "long" });
  }, 60_000);
});

describe("what is not a picture or a video", () => {
  test("is refused by its first bytes: text, pages, drawings that are programs, and lists that point elsewhere", async () => {
    await Bun.write(join(at, "near.txt"), SECRET);
    const lists = ["#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n", "ffconcat version 1.0\nfile near.txt\n", '<?xml version="1.0"?><MPD></MPD>', '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>', "<!doctype html><script>alert(1)</script>", "%PDF-1.7 aaaaaaaaaaaa", "MZ aaaaaaaaaaaaaaaaaaa", ""];
    for (const words of lists) {
      expect(kindOf(Buffer.from(words))).toBeNull();
      const file = join(at, "holiday.mp4");
      await Bun.write(file, words);
      await expect(make(file, out())).rejects.toThrow(Unfit);
    }
  });

  test("is refused also with the right first bytes, and a broken one leaves nothing", async () => {
    const good = Buffer.from(await Bun.file(await phonePicture("again.jpg")).arrayBuffer());
    const files = {
      "head.jpg": Buffer.concat([good.subarray(0, 40), Buffer.alloc(5000, 7)]),
      "head.png": Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.alloc(5000, 7)]),
      "head.mp4": Buffer.concat([Buffer.from("\0\0\0\x18ftypisom", "latin1"), Buffer.from("#EXTM3U\nfile:///etc/passwd\n".repeat(50))]),
      "head.webm": Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(5000, 7)]),
    };
    for (const [name, bytes] of Object.entries(files)) {
      await Bun.write(join(at, name), bytes);
      expect(kindOf(bytes)).not.toBeNull();
      await expect(make(join(at, name), out())).rejects.toThrow(Unfit);
    }
  });
});

describe("the desk", () => {
  let place: ReturnType<typeof bucket>, store: Bucket;
  beforeAll(() => {
    place = bucket(join(at, "bucket"));
    store = new Bucket(new Bun.S3Client({ ...KEYS, bucket: "quiz", endpoint: place.url }));
  });
  afterAll(() => place.stop());
  const newId = () => crypto.randomUUID().replaceAll("-", "");
  const desk = async (work?: typeof make, folder = join(at, `desk-${++made}`)) => {
    const one = new Desk(folder, store, work);
    await one.start();
    return { one, folder };
  };
  const until = async (done: () => Promise<boolean>) => {
    for (const end = Date.now() + 20_000; Date.now() < end; await Bun.sleep(20)) if (await done()) return;
    throw new Error("waited too long");
  };
  const picture = async (name: string) => new Uint8Array(await Bun.file(await phonePicture(name)).arrayBuffer());

  test("puts pieces together, also when one came twice or the wrong one came, and makes the file ready", async () => {
    const { one } = await desk(), bytes = await picture("pieces.jpg"), id = newId(), size = bytes.length;
    const third = Math.ceil(size / 3), cut = (n: number) => bytes.slice(n * third, (n + 1) * third);
    expect(await one.stands(id)).toEqual({ state: "gone" });
    expect(await one.take(id, size, 0, cut(0))).toEqual({ at: third });
    expect(await one.take(id, size, 0, cut(0))).toEqual({ at: third });
    expect(await one.take(id, size, 2 * third, cut(2))).toEqual({ at: third });
    expect(await one.stands(id)).toEqual({ state: "coming" });
    expect(await one.take(id, size, third, cut(1))).toEqual({ at: 2 * third });
    expect(await one.take(id, size, 2 * third, cut(2))).toEqual({ at: size });
    await until(async () => (await one.stands(id)).state === "ready");
    expect(await one.stands(id)).toMatchObject({ facts: { kind: "picture", width: 800, height: 1600 } });

    // Only the link that was made for it opens it.
    const link = store.link(id, "small.webp");
    expect((await fetch(link)).status).toBe(200);
    expect((await fetch(link, { headers: { range: "bytes=0-3" } })).status).toBe(206);
    for (const other of [link.split("?")[0]!, link.replace("small", "large"), link.replace(/Expires=\d+/, "Expires=999999")]) expect((await fetch(other)).status).toBe(403);

    await one.drop(id);
    expect([await one.stands(id), await place.all()]).toEqual([{ state: "gone" }, []]);
    await one.stop();
  });

  test("takes no more than was agreed, nothing that is no picture or video, and not two pieces at once", async () => {
    const { one } = await desk(), jpg = await picture("much.jpg"), id = newId();
    expect(await one.take(newId(), 100, 0, jpg)).toEqual({ wrong: "size" });
    expect(await one.take(newId(), 1e8, 0, new Uint8Array(PIECE + 1))).toEqual({ wrong: "size" });
    expect(await one.take(newId(), 500, 0, Buffer.from("just words, called a.jpg"))).toEqual({ wrong: "kind" });
    expect(await Promise.all([one.take(id, jpg.length * 2, 0, jpg), one.take(id, jpg.length * 2, 0, jpg)])).toContainEqual({ wrong: "busy" });
    await one.stop();
  });

  test("never takes another file in place of one that is ready, or that could not be made ready", async () => {
    const { one, folder } = await desk(), first = await picture("first.jpg"), id = newId(), bad = newId(), broken = first.slice(0, 200);
    // Of the same size and kind, so that only its bytes tell it: a drawing, with nothing after it.
    const drawn = new Uint8Array(await Bun.file("public/icon-192.png").arrayBuffer()), other = new Uint8Array(first.length);
    expect(drawn.length).toBeLessThan(first.length);
    other.set(drawn);
    await one.take(id, first.length, 0, first);
    await one.take(bad, broken.length, 0, broken);
    await until(async () => (await one.stands(id)).state === "ready" && (await one.stands(bad)).state === "failed");
    const seen = async () => [await store.facts(id), Bun.hash(await (await fetch(store.link(id, "small.webp"))).arrayBuffer()), await one.stands(bad)], before = await seen();
    const again = async (desk: Desk) => {
      expect(await desk.take(id, other.length, 0, other)).toEqual({ at: other.length }); // as for a piece that came twice
      expect(await desk.take(id, other.length, 0, other.slice(0, 1000))).toEqual({ at: other.length });
      expect(await desk.take(id, other.length, 1000, other.slice(1000))).toEqual({ at: other.length });
      expect(await desk.take(bad, first.length, 0, first)).toEqual({ at: first.length });
      await Bun.sleep(600);
      expect(await seen()).toEqual(before);
    };
    await again(one);
    await one.stop();
    const { one: next } = await desk(undefined, folder); // started again it remembers nothing, and the bucket does
    await again(next);
    place.trouble.down = true;
    await expect(next.take(id, other.length, 0, other)).rejects.toThrow(); // nor when it cannot know
    place.trouble.down = false;
    await next.drop(id);
    await next.drop(bad);
    await next.stop();
  }, 30_000);

  test("keeps a file it can't put away until the bucket answers again", async () => {
    const { one } = await desk(), bytes = await picture("later.jpg"), id = newId();
    await one.take(id, bytes.length, 0, bytes.slice(0, 1000));
    place.trouble.down = true;
    await one.take(id, bytes.length, 1000, bytes.slice(1000));
    await Bun.sleep(1500);
    expect(await one.stands(id)).toMatchObject({ state: "making" });
    place.trouble.down = false;
    await until(async () => (await one.stands(id)).state === "ready");
    await one.drop(id);
    await one.stop();
  }, 30_000);

  test("takes turns: whoever sends many files does not hold up the others, nor a video a picture", async () => {
    const order: string[] = [], free: (() => void)[] = [];
    const { one } = await desk(async (file) => {
      order.push(file.split("/").at(-1)!.split(".")[1]!);
      if (file.endsWith("video")) await new Promise<void>((ok) => free.push(ok));
      return { kind: "picture", width: 1, height: 1, bytes: 1 };
    });
    const film = new Uint8Array(40);
    film.set(Buffer.from("\0\0\0\x18ftypisom", "latin1"));
    const sent: string[] = [], video = (by: string) => one.take(sent[sent.push(newId()) - 1]!, film.length, 0, film, by);
    for (let n = 0; n < 4; n++) await video("ana"), await Bun.sleep(5);
    await video("dan");
    await until(async () => free.length === 1);
    const bytes = await picture("quick.jpg"), id = newId();
    await one.take(id, bytes.length, 0, bytes, "eva");
    await until(async () => (await one.stands(id)).state === "ready"); // while the first video is still being made
    free.shift()!();
    await until(async () => free.length === 1);
    expect(order).toEqual(["ana", "eva", "dan"]);
    for (let n = 0; n < 4; n++) await until(async () => free.length === 1), free.shift()!();
    for (const each of [...sent, id]) await until(async () => (await one.stands(each)).state === "ready"), await one.drop(each);
    await one.stop();
  });

  test("leaves nothing of a file that is taken out while it is put away", async () => {
    const { one } = await desk(), bytes = await picture("gone.jpg"), id = newId();
    place.trouble.wait = 150;
    await one.take(id, bytes.length, 0, bytes);
    await until(async () => (await place.all()).length > 0);
    await one.drop(id);
    place.trouble.wait = 0;
    await Bun.sleep(700);
    expect([await one.stands(id), await place.all()]).toEqual([{ state: "gone" }, []]);
    // Taken out in the same moment as its last piece comes, just before it or just after.
    for (const first of ["piece", "drop"]) {
      const late = newId(), take = () => one.take(late, bytes.length, 0, bytes);
      await Promise.all(first === "piece" ? [take(), one.drop(late)] : [one.drop(late), take()]);
      await Bun.sleep(300);
      expect([first, await one.stands(late), await place.all()]).toEqual([first, { state: "gone" }, []]);
    }
    await one.stop();
  });

  test("goes on after a stop with what it had, and gives up on a file that stops it twice", async () => {
    const bytes = await picture("stop.jpg"), id = newId();
    let begun = 0;
    const never = () => (begun++, new Promise<never>(() => {})); // as if the whole program went away in it
    const { one, folder } = await desk(never);
    await one.take(id, bytes.length, 0, bytes);
    await until(async () => begun === 1);
    await desk(never, folder);
    await until(async () => begun === 2);
    const { one: third } = await desk(undefined, folder);
    await until(async () => (await third.stands(id)).state !== "making");
    expect(await third.stands(id)).toEqual({ state: "failed", why: "kind", kind: "picture" });
    await third.drop(id);
    await third.stop();
  });
});

test("several of these programs share the files: all of one goes to the same one, a picture is shown while one is away, and what was on its way when more came is not lost", async () => {
  const place = bucket(join(at, "shared")), { d1 } = await table(), secret = "for this test alone, 32 letters or more";
  const start = async (n: number) => {
    const [port] = freePorts(1);
    const proc = Bun.spawn(["bun", "src/files.ts"], { stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", MEDIA_SECRET: secret, MEDIA_FOLDER: join(at, `program-${n}`), S3_ENDPOINT: place.url, S3_BUCKET: "quiz", S3_ACCESS_KEY_ID: KEYS.accessKeyId, S3_SECRET_ACCESS_KEY: KEYS.secretAccessKey } });
    for (const end = Date.now() + 10_000; Date.now() < end && !(await fetch(`http://127.0.0.1:${port}/healthz`).then((r) => r.ok, () => false)); ) await Bun.sleep(30);
    return { url: `http://127.0.0.1:${port}`, proc };
  };
  const all = await Promise.all([1, 2, 3].map(start));
  try {
    const bytes = new Uint8Array(await Bun.file(await phonePicture("shared.jpg")).arrayBuffer()), half = Math.floor(bytes.length / 2);
    const one = new Media(d1, all[0]!.url, secret), three = new Media(d1, all.map((a) => a.url).join(","), secret), again = new Media(d1, all.map((a) => a.url).reverse().join(","), secret);
    const send = async (id: string, by: Media, from = 0) => { for (let at = from; at < bytes.length; ) ({ at } = await by.piece(viewer, id, at, bytes.slice(at, at === 0 ? half : undefined).buffer)); };
    const ready = async (ids: string[], by: Media) => { for (const end = Date.now() + 20_000; Date.now() < end; await Bun.sleep(50)) if (Object.values(await by.stand(viewer, ids)).every((s) => s.state === "ready")) return true; return false; };
    // Begun while there was one of them.
    const [whole, begun] = [await one.begin(viewer, bytes.length), await one.begin(viewer, bytes.length)];
    await send(whole, one);
    await one.piece(viewer, begun, 0, bytes.slice(0, half).buffer);
    await send(begun, three, half);
    expect(await ready([whole, begun], three)).toBe(true);
    // Each file by another of those who ask, whatever order they know the programs in.
    const ids: string[] = [];
    for (let i = 0; i < 8; i++) {
      const id = await three.begin(viewer, bytes.length);
      await three.piece(viewer, id, 0, bytes.slice(0, half).buffer);
      expect(await again.piece(viewer, id, half, bytes.slice(half).buffer)).toEqual({ at: bytes.length });
      ids.push(id);
      expect(await ready([id], again)).toBe(true);
    }
    all[1]!.proc.kill("SIGKILL");
    await all[1]!.proc.exited;
    for (const id of ids) expect((await fetch((await new Media(d1, all.map((a) => a.url).join(","), secret).link(id, "small.webp"))!)).status).toBe(200);
  } finally {
    for (const { proc } of all) proc.kill();
    await place.stop();
  }
}, 40_000);

test("the cage lets a program reach no network, not even through another one, and takes its memory and time away", async () => {
  const python = async (code: string, megabytes = 500, seconds = 20) => {
    const child = Bun.spawn([process.execPath, "src/files/cage.ts", String(megabytes), String(seconds), "1", "/usr/bin/env", "python3", "-c", code], { env: { SECRET }, stdout: "pipe", stderr: "pipe" });
    const said = (await new Response(child.stdout).text()) + (await new Response(child.stderr).text());
    await child.exited;
    return `${said}${child.signalCode ?? ""}`;
  };
  for (const kind of ["AF_INET", "AF_INET6", "AF_UNIX"]) expect(await python(`import socket; socket.socket(socket.${kind})`)).toContain("Operation not permitted");
  expect(await python("import subprocess; print(subprocess.run(['python3', '-c', 'import socket; socket.socket()'], capture_output=True).stderr.decode())")).toContain("Operation not permitted");
  expect(await python("import os; print('sees', dict(os.environ).get('SECRET'))")).toContain("sees None");
  expect(await python("a = b'x' * 300_000_000", 100)).toContain("MemoryError");
  expect(await python("while True: pass", 500, 1)).toContain("SIGKILL");
});
