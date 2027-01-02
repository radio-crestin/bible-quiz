/** What whoever runs the site may set, each with a variable of the same name in its environment. None of it is a secret. */
export const SETTINGS = {
  /** The site's name in Romanian: on its pages, in its emails, in a search and as an installed app. In English it is always Bible Quiz. */
  APP_NAME: "Concurs Biblic",
  /** Whoever puts the site online: the privacy page names them, and where to write to them. */
  CONTROLLER: "Radio Creștin",
  CONTACT: "contact@radiocrestin.ro",
  /**
   * The email of the site's owner, who alone sees /admin and says what goes in the public list. Set it where the site runs, never here: this file is public.
   * They alone also see the other domains, from the main one, and name who looks after each. At another domain the same email makes them an owner of that one alone.
   * An account with this email becomes the owner's once it is proven to be theirs: by Google, or by a new password through an emailed link (src/worker/auth.ts). Empty: whoever `bun src/owner.ts` named.
   */
  OWNER_EMAIL: "",
  /** Where the site's code is. The home page links to it only while everyone can open it: see src/worker/source.ts. Empty: never. */
  SOURCE: "https://github.com/radio-crestin/bible-quiz",
  /**
   * Where the emails come from: a domain that Telnyx has checked, and that takes emails itself. The first one from mail.versete-biblice.ro, which took none, went to Spam.
   * And where they are handed in: Telnyx, or a service of our own that takes its calls, as ours does online. They go out once the site has TELNYX_API_KEY, the key for that address: change the two together.
   */
  MAIL_FROM: "concurs@versete-biblice.ro",
  TELNYX_URL: "https://api.telnyx.com/v2",
  /**
   * People can say in their own words what quiz they want, once the site has OPENROUTER_API_KEY: src/worker/choose.ts. The model must take a JSON schema;
   * with this one, Claude Haiku 5.5, a quiz costs about a fifth of a cent (2026-12-30: $0.10 for a million tokens in, $0.50 out). An empty AI_MODEL switches it off.
   */
  OPENROUTER_URL: "https://openrouter.ai/api/v1",
  AI_MODEL: "anthropic/claude-haiku-5.5",
  /** How many such quizzes a day, for everybody together. */
  AI_A_DAY: "1000",
  /**
   * Which steps people take on the site goes to PostHog, in the European Union, without anything about who they are: src/worker/posthog.ts. Its token is of the public kind.
   * Only what is told at MOVED_TO, or at a domain in SITES, is passed on, so a copy of the site sends nothing. Empty: never.
   */
  POSTHOG_URL: "https://eu.i.posthog.com",
  POSTHOG_TOKEN: "phc_xCjrRFVQmLb6HNU5amvdvTMntQNQHDE5K6DQh4isAQWK",
  /** Where the Romanian text of the Bible comes from, once for the database: the interface at versete-biblice.ro, with the translation's name. */
  BIBLE_RO: "https://versete-biblice.ro/api/v1/bible/vdcc",
  /** Tokens of Chrome's trial of web MCP, with commas: one for each domain where the browser's assistant gets the site's tools without a flag. docs/assistants.md. */
  WEBMCP_TRIAL: "",
  /**
   * Other domains, each a site of its own with its own people, quizzes, games and owners: src/sites.ts. As JSON, with what is not as at the main one:
   * {"quiz.example.org": {"APP_NAME": "Joc Biblic", "MAIL_FROM": "quiz@example.org", "CONTACT": "contact@example.org", "CONTROLLER": "Example"}, "quiz.example.net": {}}.
   * Without a MAIL_FROM of its own, a domain's emails come from the one above, with its own name and links in them.
   */
  SITES: "",
  /**
   * Only at a site where versions are tried before they go online: the address of the real one, as https://quiz.example.org. Each page then says that it is the test site, no search lists any,
   * no email is sent and no step is counted, whatever else is set: src/worker/trial.ts.
   */
  TRIAL_OF: "",
  /** The address the site had before, and the one its pages lead to since: see src/worker/index.ts. A site that never moved leaves the first one empty. */
  MOVED_FROM: "concurs.radiocrestin.ro",
  MOVED_TO: "https://concurs.versete-biblice.ro",
  /**
   * Shown at /.well-known/, for the directories that list the site: these prove that its address is ours.
   * ChatGPT's page gives the first one when the plugin is sent in. The second is the open half of the key that publishes server.json.
   */
  OPENAI_CHALLENGE: "fDllk7ymr4quixQuI3Z3QTP9tv-aCYvtE_mgm3iLJBw",
  MCP_REGISTRY_PROOF: "v=MCPv1; k=ed25519; p=TP8WSvGp8dT9ysl6I0y2duFxED3tiqbhqyiN6rcvTWQ=",
  /**
   * Once the app is in a store, these let a phone that has it open a game's link in it: docs/app.md. Empty: links open in the browser.
   * The team's ID at Apple, ten letters and digits; and the SHA-256 of the key that Google Play signs with, as Play shows it, with commas if there are more.
   * The team is also a part of signing in with Apple, on the site and in the app: docs/deploy.md.
   */
  APPLE_TEAM: "",
  ANDROID_KEYS: "",
  /** Where words to the phones of the app's players are handed in: src/worker/push.ts. An app that Xcode itself put on a phone hears only from https://api.sandbox.push.apple.com. */
  APNS_URL: "https://api.push.apple.com",
  FCM_URL: "https://fcm.googleapis.com",
};

export const settings = Object.fromEntries(Object.entries(SETTINGS).map(([name, usual]) => [name, process.env[name] ?? usual])) as typeof SETTINGS;
