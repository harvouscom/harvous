/** What the Worker is given, and the few shapes its parts pass to each other. */

export interface MailboxConfig {
  product: Product;
  /** Send from this address instead, with replies going to the mailbox. */
  sendAs?: string;
  /** Where another mail host forwards this mailbox. */
  alias?: string;
}

export type Product = 'harvous' | 'hmc';

export interface OutgoingMessage {
  from: { email: string; name: string };
  to: string[];
  cc?: string[];
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
  headers?: Record<string, string>;
  attachments?: { content: string; filename: string; type: string; disposition: 'attachment' }[];
}

export interface Env {
  SLACK_BOT_TOKEN?: string;
  SLACK_SIGNING_SECRET?: string;
  SLACK_CHANNEL?: string;
  /** Where Here's My Church goes: its map reviews and its mail. */
  HMC_CHANNEL?: string;
  HQ_TEAM?: string;
  HARVOUS_ADMIN_SECRET?: string;
  MAIL_COPY_TO?: string;
  MAIL_FALLBACK_TO?: string;
  HARVOUS_API: string;
  HARVOUS_APP: string;
  HMC_SITE: string;
  MAILBOXES: Record<string, MailboxConfig>;
  EMAIL?: { send(message: OutgoingMessage): Promise<{ messageId: string }> };
  /** hmc-api's HqReview entrypoint, which only this account's Workers can reach. */
  HMC_API?: { fetch(url: string, init?: RequestInit): Promise<Response> };
  HQ: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(url: string, init?: RequestInit): Promise<Response> };
  };
}

export interface Member {
  slackId: string;
  name: string;
  email: string;
}

export interface Person {
  email: string;
  name: string;
}

/** An email that arrived, without the bytes of its files (the Worker carries those to Slack). */
export interface InboundMail {
  recipient: string;
  from: Person;
  replyTo: string | null;
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  messageId: string | null;
  references: string[];
  /** Nobody typed it: an auto-reply, a list, a receipt, an invite. */
  automatic: boolean;
  /** HQ sent it, and it came back to one of our own addresses. */
  fromHq: boolean;
  fileNames: string[];
}

export type Block = Record<string, unknown>;
export interface SlackMessage {
  text: string;
  blocks: Block[];
}

/** What a request to the room comes back with: Slack's answer now, and work to do after it. */
export interface RoomAnswer {
  body?: unknown;
  later?: Job;
}

export interface SlackFile {
  name?: string;
  size?: number;
  mimetype?: string;
  url_private_download?: string;
  url_private?: string;
}

/** Where a press happened, so its answer lands in the same place. */
export interface Place {
  channel: string;
  user: string;
  ts: string;
  responseUrl: string;
  /** Pressed on an answer only this person sees. */
  whisper: boolean;
}

export interface Draft {
  from: string;
  to: string[];
  cc: string[];
  subject: string;
  /** In Slack's marks. */
  text: string;
  files: SlackFile[];
  /** The item this email is about; it is sent into that post's thread. */
  item?: string;
}

export type Job =
  | { kind: 'command'; form: Record<string, string> }
  | { kind: 'interactive'; payload: any }
  | { kind: 'event'; eventId: string; event: any }
  | { kind: 'answer'; text: string; place: Place }
  | { kind: 'press'; action: string; value: string; place: Place }
  | { kind: 'send'; member: Member; draft: Draft }
  | { kind: 'decline'; member: Member; item: string; note: string }
  | { kind: 'note'; member: Member; item: string; note: string }
  | { kind: 'mail'; mail: InboundMail }
  | { kind: 'tick'; at: number }
  /** Harvous says one of these changed. */
  | { kind: 'changed'; what: 'ticket' | 'church' }
  | ReviewJob;

/** What a map form does after Slack has its answer. */
export type ReviewJob = { kind: 'review'; viewId: string; place: Place } & (
  | { step: 'fill'; churchId: string }
  | { step: 'save'; member: Member; churchId: string; item?: string; typed: Record<string, string> }
  | { step: 'add'; member: Member; typed: Record<string, string>; anyway: boolean }
  | { step: 'fix'; member: Member; item: string; typed: Record<string, string> }
  | { step: 'hide'; member: Member; churchId: string; reason: string }
);
