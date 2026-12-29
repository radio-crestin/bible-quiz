/** What whoever runs the site may set, each with a variable of the same name in its environment. None of it is a secret. */
export const SETTINGS = {
  /** Whoever puts the site online: the privacy page names them, and where to write to them. */
  CONTROLLER: "Radio Creștin",
  CONTACT: "contact@radiocrestin.ro",
  /** Where the site's code is. The home page links to it only while everyone can open it: see src/worker/source.ts. Empty: never. */
  SOURCE: "https://github.com/radio-crestin/bible-quiz",
  /**
   * Where the emails come from: a domain that Telnyx has checked, and that mail services know. The first one from mail.versete-biblice.ro, a new domain that takes no emails itself, went to Spam.
   * And where they are handed in: Telnyx, or a service of our own that takes its calls, as ours does online. They go out once the site has TELNYX_API_KEY, the key for that address: change the two together.
   */
  MAIL_FROM: "concurs@mail.radiocrestin.ro",
  TELNYX_URL: "https://api.telnyx.com/v2",
  /** The address the site had before, and the one its pages lead to since: see src/worker/index.ts. A site that never moved leaves the first one empty. */
  MOVED_FROM: "concurs.radiocrestin.ro",
  MOVED_TO: "https://concurs.versete-biblice.ro",
  /**
   * Shown at /.well-known/, for the directories that list the site: these prove that its address is ours.
   * ChatGPT's page gives the first one when the plugin is sent in. The second is the open half of the key that publishes server.json.
   */
  OPENAI_CHALLENGE: "fDllk7ymr4quixQuI3Z3QTP9tv-aCYvtE_mgm3iLJBw",
  MCP_REGISTRY_PROOF: "v=MCPv1; k=ed25519; p=TP8WSvGp8dT9ysl6I0y2duFxED3tiqbhqyiN6rcvTWQ=",
};

export const settings = Object.fromEntries(Object.entries(SETTINGS).map(([name, usual]) => [name, process.env[name] ?? usual])) as typeof SETTINGS;
