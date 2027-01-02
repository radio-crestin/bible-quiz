/** The game's music, some megabytes, and the hymns are not in the app: each comes from the site when it is played for the first time. From then on it is kept on the phone, under a name that says what is in it, so that another one under the same name is asked for. */
import { Directory, File, Paths } from "expo-file-system";
import { SITE } from "./site";

const MUSIC = require("./.made/music.json") as Record<string, string>;
/** Where on the phone one of the site's songs is: "tunes/think-1", "hymns/silent-night". */
export async function kept(name: string): Promise<string> {
  const folder = new Directory(Paths.cache, "music"), its = name.replace("/", "-"), file = new File(folder, `${its}-${MUSIC[name]}.mp3`);
  if (file.exists) return file.uri;
  folder.create({ idempotent: true, intermediates: true });
  const coming = new File(folder, `${its}.part`);
  await File.downloadFileAsync(`${SITE}/${name}.mp3`, coming, { idempotent: true });
  for (const one of folder.list()) if (one.name.startsWith(`${its}-`) && one instanceof File) one.delete(); // as it was before
  await coming.move(file);
  return file.uri;
}
