/** The room behind a code. */
export const roomOf = (env: Env, code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));
/** Where people who play online meet: one for the whole site. */
export const meeting = (env: Env) => env.ONLINE.get(env.ONLINE.idFromName("all"));
