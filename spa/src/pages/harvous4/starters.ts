/**
 * Notebooks that are ready to start. Each page is a passage and one question to answer in your own words.
 *
 * Nothing is written for you: a page becomes a note when you open it and type. So taking one of these
 * adds a name to your shelf, and no notes to your account.
 */
import { normalizeFolderKey } from '@/utils/note-folder-display';
import { bookIn, type Cover, type Glyph } from './shelf';

export type StarterPage = { id: string; title: string; passage: string; ask: string };
export type Starter = {
  id: string;
  title: string;
  line: string;
  cover: Cover;
  glyph: Glyph;
  pages: StarterPage[];
  /** A notebook you fill in over and over with the same kind of page. */
  sheet?: { html: string };
  find: string;
};

type Row = [title: string, passage: string, ask: string];
const study = (id: string, title: string, line: string, cover: Cover, glyph: Glyph, find: string, rows: Row[]): Starter => ({
  id, title, line, cover, glyph, find,
  pages: rows.map(([name, passage, ask], i) => ({ id: `starter_${id}_${i + 1}`, title: name, passage, ask })),
});
const sheet = (id: string, title: string, line: string, cover: Cover, glyph: Glyph, find: string, html: string): Starter => ({
  id, title, line, cover, glyph, find, pages: [], sheet: { html },
});

export const STUDIES: Starter[] = [
  study('ascent', 'Psalms of ascent', '15 short psalms', 'blue', 'scroll', 'psalm pilgrimage songs worship', [
    ['A cry from far away', 'Psalm 120', 'What is the writer tired of?'],
    ['Where help comes from', 'Psalm 121', 'How many times is the LORD said to keep or watch?'],
    ['Glad to go', 'Psalm 122', 'What does the writer ask for the city?'],
    ['Eyes lifted up', 'Psalm 123', 'What picture is used for waiting on God?'],
    ['If the LORD had not', 'Psalm 124', 'What would have happened without him?'],
    ['Like the mountains', 'Psalm 125', 'What is compared to the mountains, and why?'],
    ['Tears and joy', 'Psalm 126', 'What is sown, and what is carried home?'],
    ['Unless the LORD builds', 'Psalm 127', 'What kinds of work does it call vain?'],
    ['Around the table', 'Psalm 128', 'What does this blessing look like at home?'],
    ['Pressed but not beaten', 'Psalm 129', 'What has the LORD done for the one who suffered?'],
    ['Out of the depths', 'Psalm 130', 'What gives the writer hope while waiting?'],
    ['A quiet soul', 'Psalm 131', 'What has the writer stopped chasing?'],
    ['A place for God', 'Psalm 132', 'What did David promise, and what did the LORD promise?'],
    ['Together', 'Psalm 133', 'What two pictures show what unity is like?'],
    ['A blessing at night', 'Psalm 134', 'Who blesses whom?'],
  ]),
  study('lost', 'Lost and found', 'Luke 15, a week', 'pink', 'heart', 'luke parable grace prodigal son', [
    ['Who was listening', 'Luke 15:1-2', 'Who came near, and who complained?'],
    ['The sheep', 'Luke 15:3-7', 'What does the shepherd do when he finds it?'],
    ['The coin', 'Luke 15:8-10', 'What is the same in this story and the last one?'],
    ['The son who left', 'Luke 15:11-16', 'What did he ask for, and where did it lead?'],
    ['The way home', 'Luke 15:17-20', 'What did the son plan to say? What did his father do first?'],
    ['The feast', 'Luke 15:21-24', 'What does the father give him?'],
    ['The son who stayed', 'Luke 15:25-32', 'Why is he angry? How does the story end for him?'],
  ]),
  study('prayer', 'The Lord’s Prayer', 'A line a day', 'ochre', 'bread', 'matthew prayer pray sermon mount', [
    ['Our Father', 'Matthew 6:5-9', 'How does Jesus say not to pray? Who are we speaking to?'],
    ['Your name', 'Matthew 6:9', 'What would it mean for God’s name to be treated as holy?'],
    ['Your kingdom', 'Matthew 6:10', 'Where do you long to see his will done?'],
    ['Our bread', 'Matthew 6:11', 'What do you need for today?'],
    ['Our debts', 'Matthew 6:12-15', 'What does Jesus say about forgiving others?'],
    ['Lead us', 'Matthew 6:13', 'Where do you need to be kept today?'],
  ]),
  study('ruth', 'Ruth', 'Four evenings', 'green', 'seedling', 'ruth naomi boaz loyalty old testament', [
    ['Empty', 'Ruth 1', 'What has Naomi lost, and what does Ruth choose?'],
    ['In the field', 'Ruth 2', 'What does Boaz notice about Ruth?'],
    ['At the threshing floor', 'Ruth 3', 'What does Ruth ask for, and what does Boaz promise?'],
    ['Full', 'Ruth 4', 'Who is in the family tree at the end?'],
  ]),
  study('jonah', 'Jonah', 'Four days', 'ink', 'sailboat', 'jonah nineveh mercy old testament', [
    ['Running', 'Jonah 1', 'Who prays in this chapter, and who does not?'],
    ['Inside the fish', 'Jonah 2', 'What does Jonah thank God for?'],
    ['Nineveh', 'Jonah 3', 'What does the whole city do?'],
    ['The question', 'Jonah 4', 'What is Jonah angry about? What does God ask him?'],
  ]),
  study('hope', 'Hope', 'Six passages', 'blue', 'sun', 'hope suffering comfort waiting topic', [
    ['Hope that does not fail', 'Romans 5:1-5', 'What leads to what in these verses?'],
    ['New every morning', 'Lamentations 3:19-26', 'What does the writer call to mind?'],
    ['Why so downcast', 'Psalm 42', 'What does the writer say to his own soul?'],
    ['An anchor', 'Hebrews 6:13-20', 'What two things make this hope sure?'],
    ['A living hope', '1 Peter 1:3-9', 'What has God given, and where is it kept?'],
    ['Hope you cannot see', 'Romans 8:18-25', 'Who is groaning, and what are they waiting for?'],
  ]),
  study('advent', 'Advent', 'Four weeks', 'purple', 'star', 'advent christmas season hope peace joy love', [
    ['Hope', 'Isaiah 9:2-7', 'What names is the child given?'],
    ['Peace', 'Micah 5:2-5', 'Where will he come from, and what will he do?'],
    ['Joy', 'Luke 2:8-20', 'Who hears the news first, and what do they do with it?'],
    ['Love', '1 John 4:7-12', 'How did God show his love?'],
  ]),
];

const part = (title: string) => `<h2>${title}</h2><p></p>`;
export const SHEETS: Starter[] = [
  sheet('sermon', 'Sermon notes', 'One page a week', 'green', 'church', 'sunday church message preaching',
    part('The passage') + part('The main point') + part('What stood out') + part('What I will do')),
  sheet('journal', 'Prayer journal', 'A page a day', 'purple', 'key', 'prayer pray daily',
    part('Thank you') + part('I’m sorry') + part('Please help') + part('What I heard')),
  sheet('chapter', 'Chapter a day', 'One page for each', 'ochre', 'scroll', 'bible reading daily summary',
    part('What happens') + part('What it says about God') + part('One verse to keep')),
];

export const STARTERS = [...STUDIES, ...SHEETS];

const plain = (name: string) => normalizeFolderKey(name.replace(/ \d+$/, ''));

/**
 * The starter a notebook came from: by a page written from it, so it holds after a new name. Before the
 * first page is written only the name says so. A folder of your own called "Hope" stays your own.
 */
export function starterOf(name: string, pages: { startedFrom?: string | null }[]): Starter | undefined {
  if (!pages.length) return STARTERS.find((starter) => normalizeFolderKey(starter.title) === plain(name));
  const from = pages.map((page) => /^starter_([a-z]+)_/.exec(page.startedFrom ?? '')?.[1]).find(Boolean);
  return STARTERS.find((starter) => starter.id === from);
}

export function findStarters(text: string): Starter[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return STARTERS;
  const book = bookIn(text);
  return STARTERS.filter((starter) => {
    const haystack = `${starter.title} ${starter.line} ${starter.find}`.toLowerCase();
    return words.every((word) => haystack.includes(word)) || (book !== null && starter.pages.some((page) => bookIn(page.passage) === book));
  });
}

/** The name itself, or with a number after it when a notebook already has it. */
export function freeName(wanted: string, taken: string[]): string {
  const keys = new Set(taken.map(normalizeFolderKey));
  let name = wanted;
  for (let n = 2; keys.has(normalizeFolderKey(name)); n += 1) name = `${wanted} ${n}`;
  return name;
}

/** "Luke 15:1–2", with the dash a reader expects. */
export const shown = (passage: string) => passage.replace(/(\d)-(\d)/g, '$1–$2');
