'use strict';
/**
 * The fictional library. Every title, person, artist, channel and programme
 * here is invented for the harness; nothing references real media.
 *
 * Art direction ("AetherFlow UI v2"): deep slate background, one flat
 * geometric motif per title, one accent colour per title, no gradients.
 */

const ACCENTS = {
  indigo: '#818cf8', teal: '#2dd4bf', sky: '#38bdf8', emerald: '#34d399',
  amber: '#fbbf24', rose: '#fb7185', violet: '#c084fc',
};

// Motifs understood by lib/art.js
const MOTIFS = ['sunStripes', 'rings', 'archDot', 'nestedSquares', 'skyline', 'diagonal', 'crescent', 'waves', 'dotGrid'];

/** A shared pool of fictional performers so cast pages link across titles. */
const PEOPLE = [
  'Mara Okafor', 'Julian Strand', 'Priya Halvorsen', 'Tomas Reyes-Lind', 'Elise Marchetti', 'Kenji Arlow',
  'Noor Castellan', 'Wren Abernathy', 'Dmitri Vale', 'Ines Whitlock', 'Callum Feroze', 'Sofia Brandt',
  'Oren Lacasse', 'Hana Mbeki', 'Leo Sandoval', 'Astrid Quill', 'Ravi Delacroix', 'Talia Nkemelu',
  'Bastian Ure', 'Marisol Penhale', 'Felix Okonjo', 'Yara Lindqvist', 'Corin Ashdown', 'Lucia Thorne',
  'Emeka Rasmussen', 'Greta Solano', 'Idris Kowalczyk', 'Junia Faraday', 'Matteo Orrin', 'Selene Avakian',
];
const DIRECTORS = ['Anouk Hale', 'Rafael Imre', 'Odette Kim-Laurent', 'Samir Westcott', 'Lena Varga', 'Hollis Grange'];
const STUDIOS = ['Lowlight Pictures', 'Meridian Arc Films', 'Slate & Signal', 'Northbank Studio', 'Quiet Engine Media'];

/**
 * Movies. `minutes` is the runtime; `cast` indexes into PEOPLE.
 * Flags: audioLangs (extra audio streams), subs (sidecar SRT languages),
 * versions (multi-version naming), logo (generate a transparent clear-logo).
 */
const MOVIES = [
  { title: 'Silver Meridian', year: 2019, minutes: 128, genres: ['Science Fiction', 'Drama'], mpaa: 'PG-13', rating: 7.6, critic: 84,
    motif: 'sunStripes', accent: ACCENTS.amber, logo: true, subs: ['eng'],
    tagline: 'Every orbit ends where it began.',
    plot: 'A survey pilot charting a dying relay network discovers a signal repeating her own flight logs from a mission she has not flown yet. With her fuel and her crew\'s patience running low, she has to decide which version of the route to trust.',
    cast: [[0, 'Captain Ilse Moreau'], [1, 'Dr. Aran Pike'], [4, 'Teodora Vance'], [9, 'Relay Controller'], [13, 'Young Ilse']] },
  { title: 'The Quiet Harbor', year: 2017, minutes: 112, genres: ['Drama', 'Mystery'], mpaa: 'PG-13', rating: 7.9, critic: 91,
    motif: 'rings', accent: ACCENTS.sky, logo: false, subs: ['eng', 'spa'], audioLangs: ['eng', 'spa'],
    tagline: 'Some tides only turn once.',
    plot: 'When the harbourmaster of a fog-bound fishing town vanishes, his estranged daughter returns to run the port for a single season. The ledgers he left behind point to a promise the whole town has been keeping from her.',
    cast: [[2, 'Maren Holt'], [5, 'Silas Holt'], [6, 'Ada Fenwick'], [12, 'Constable Rook'], [17, 'Bette Lorne'], [20, 'Ferryman']] },
  { title: 'Paper Satellites', year: 2021, minutes: 94, genres: ['Animation', 'Family'], mpaa: 'PG', rating: 7.2, critic: 88,
    motif: 'dotGrid', accent: ACCENTS.indigo, logo: true, subs: ['eng'],
    tagline: 'Fold it. Launch it. Believe it.',
    plot: 'Two siblings build a constellation of origami satellites to reach their father on a remote research station. Their paper fleet works better than anyone expected, and the whole neighbourhood gets pulled into orbit.',
    cast: [[13, 'Pip (voice)'], [7, 'Juno (voice)'], [3, 'Dad (voice)'], [19, 'Mrs. Albright (voice)']] },
  { title: 'Glass Orchard', year: 2016, minutes: 118, genres: ['Drama', 'Romance'], mpaa: 'PG-13', rating: 6.9, critic: 72,
    motif: 'archDot', accent: ACCENTS.emerald, logo: false, versions: ['1080p', '720p'],
    tagline: 'What grows here was never meant to break.',
    plot: 'A glassblower inherits a greenhouse full of impossible fruit and the debts that come with it. A botanist sent to appraise the orchard stays far longer than her contract allows.',
    cast: [[4, 'Rosalind Ash'], [10, 'Benedikt Kaur'], [15, 'Aunt Philippa'], [22, 'The Appraiser']] },
  { title: 'The Long Crossing', year: 2014, minutes: 160, genres: ['Adventure', 'History'], mpaa: 'PG-13', rating: 8.1, critic: 93,
    motif: 'waves', accent: ACCENTS.teal, logo: true, subs: ['eng'],
    tagline: 'Three thousand miles. One ledger. No way back.',
    plot: 'In 1847 a cartographer and a stowaway cross an uncharted ocean aboard a failing merchant ship. Their map becomes the only thing the crew agrees on, and the only thing worth stealing.',
    cast: [[1, 'Edmund Kell'], [11, 'Nell Avery'], [8, 'Captain Thorne'], [16, 'First Mate Oduya'], [24, 'Quartermaster'], [28, 'Cabin Boy']] },
  { title: 'Lantern Season', year: 2022, minutes: 101, genres: ['Fantasy', 'Family'], mpaa: 'PG', rating: 7.4, critic: 86,
    motif: 'crescent', accent: ACCENTS.rose, logo: false,
    tagline: 'Light one. Make a wish. Mind the moon.',
    plot: 'Every autumn the village of Brindle floats ten thousand paper lanterns, and every autumn one comes back. This year a girl follows the returning lantern into the hills and finds who has been sending it.',
    cast: [[19, 'Odessa Finch'], [14, 'Grandpa Finch'], [21, 'The Lamplighter'], [26, 'Mayor Pell']] },
  { title: 'Low Tide Radio', year: 2018, minutes: 89, genres: ['Comedy', 'Drama'], mpaa: 'R', rating: 7.0, critic: 79,
    motif: 'skyline', accent: ACCENTS.violet, logo: true,
    tagline: 'Broadcasting nightly. Listening rarely.',
    plot: 'A late-night DJ at a struggling coastal station starts taking calls from someone who claims to be broadcasting from the same booth thirty years earlier. Ratings soar; his sanity does not.',
    cast: [[3, 'Gus Marlowe'], [9, 'Dee Calloway'], [18, 'Station Owner'], [25, 'The Caller']] },
  { title: 'Northern Static', year: 2020, minutes: 107, genres: ['Thriller', 'Science Fiction'], mpaa: 'R', rating: 6.8, critic: 70,
    motif: 'diagonal', accent: ACCENTS.sky, logo: false, subs: ['eng'],
    tagline: 'The aurora is transmitting.',
    plot: 'A radio astronomer at an Arctic array decodes a pattern hidden in auroral noise. As the station loses contact with the mainland, the pattern begins to answer back.',
    cast: [[6, 'Dr. Kaia Sorensen'], [8, 'Mikkel Brandt'], [23, 'Station Chief Holm'], [29, 'Engineer Tove']] },
  { title: 'Saltwater Hymn', year: 2015, minutes: 122, genres: ['Drama', 'Music'], mpaa: 'PG-13', rating: 7.3, critic: 81,
    motif: 'nestedSquares', accent: ACCENTS.teal, logo: false,
    tagline: 'Sing it before the sea does.',
    plot: 'A choir of retired fishermen enters a national competition to save their chapel from the rising sea. Their new conductor has never heard a hymn sung in the old way, and they have never sung in tune.',
    cast: [[12, 'Father Ewan'], [17, 'Cora Penhallow'], [20, 'Big Tam'], [27, 'Competition Judge']] },
  { title: 'Copper Sky', year: 2023, minutes: 115, genres: ['Western', 'Action'], mpaa: 'R', rating: 6.5, critic: 64,
    motif: 'sunStripes', accent: ACCENTS.rose, logo: true,
    tagline: 'The mine is dry. The town is not.',
    plot: 'A disgraced surveyor returns to a copper boomtown to testify about a collapse she was blamed for. The company that owns the town would rather she never reached the courthouse.',
    cast: [[11, 'Hester Vane'], [16, 'Marshal Abel Cree'], [24, 'Cornelius Dray'], [5, 'Doc Whitcombe'], [28, 'Tobias']] },
  { title: 'The Ninth Window', year: 2024, minutes: 98, genres: ['Mystery', 'Thriller'], mpaa: 'PG-13', rating: 7.1, critic: 77,
    motif: 'nestedSquares', accent: ACCENTS.indigo, logo: false, subs: ['eng'],
    tagline: 'Eight windows face the street. Count again.',
    plot: 'An insurance investigator photographing a townhouse finds nine lit windows in every picture and only eight in the building. The ninth room has a tenant, and the tenant has been expecting her.',
    cast: [[2, 'Vera Lindqvist'], [10, 'Mr. Albescu'], [22, 'Detective Sharpe'], [29, 'The Tenant']] },
  { title: 'Field Notes from Orbit', year: 2025, minutes: 85, genres: ['Documentary', 'Science Fiction'], mpaa: 'PG', rating: 8.0, critic: 95,
    motif: 'rings', accent: ACCENTS.emerald, logo: true,
    tagline: 'A year above, told from the inside.',
    plot: 'Assembled from the private journals of a fictional orbital crew, this speculative documentary follows a year of repairs, birthdays and small disasters aboard a research platform. It is quietly funny and occasionally devastating.',
    cast: [[0, 'Narrator'], [7, 'Commander Ytte'], [15, 'Flight Surgeon'], [26, 'Payload Specialist']] },
];

const SHOWS = [
  { title: 'Harborlight', year: 2021, genres: ['Drama', 'Mystery'], mpaa: 'TV-14', rating: 8.2, motif: 'archDot', accent: ACCENTS.teal,
    studio: 'Northbank Studio', status: 'Continuing',
    plot: 'A lighthouse restored as a boutique hotel draws guests who all seem to be looking for the same missing keeper. Each season unravels one more night of the storm that closed it.',
    cast: [[2, 'Maren Holt'], [14, 'Ellis Brand'], [19, 'Pippa Sorrel'], [21, 'The Keeper']],
    seasons: [
      { n: 1, episodes: [
        ['The Lamp Room', 52], ['Guest Ledger', 47], ['Fog Signal', 50], ['The Third Landing', 44], ['Lowwater', 56], ['Keeper\'s Log', 58]] },
      { n: 2, episodes: [
        ['Spring Tide', 49], ['The Ferry Ticket', 46], ['Salt Glass', 42], ['North Light', 51], ['Night Watch', 55]] },
    ] },
  { title: 'The Cartographers', year: 2023, genres: ['Comedy', 'Adventure'], mpaa: 'TV-PG', rating: 7.6, motif: 'dotGrid', accent: ACCENTS.amber,
    studio: 'Slate & Signal', status: 'Ended',
    plot: 'The last six employees of a paper-map company are sent to survey a town that GPS insists does not exist. It exists, and it has opinions.',
    cast: [[3, 'Hugo Ferrant'], [9, 'Delia Moss'], [18, 'Otto Brisk'], [25, 'Mayor Quill']],
    seasons: [{ n: 1, episodes: [['Scale 1:50,000', 24], ['Contour Lines', 22], ['Here Be Dragons', 27], ['The Legend', 25], ['True North', 30]] }] },
  { title: 'Kepler Night Shift', year: 2024, genres: ['Science Fiction', 'Drama'], mpaa: 'TV-14', rating: 7.8, motif: 'crescent', accent: ACCENTS.violet,
    studio: 'Quiet Engine Media', status: 'Continuing',
    plot: 'On a mining station that only runs at night, a skeleton crew keeps the machines turning while the day shift sleeps. Something in the lower decks has started keeping their hours.',
    cast: [[6, 'Supervisor Anya Roth'], [8, 'Bram Oyelaran'], [23, 'Medic Lisle'], [27, 'Dispatcher']],
    seasons: [{ n: 1, episodes: [['Graveyard Rotation', 41], ['Pressure Drop', 38], ['Echo Shaft', 45], ['Day Shift', 36], ['Long Night', 43]] }] },
];

const EPISODE_PLOTS = [
  'A routine check turns up something nobody can explain, and the crew splits over whether to report it.',
  'An unexpected visitor arrives with a story that does not match the records.',
  'Old rivalries resurface when a storm traps everyone under one roof for the night.',
  'A missing object reappears in the one place nobody thought to look.',
  'Plans fall apart in the best possible way when the team improvises a solution.',
  'The truth about the first night finally comes out, though not from who anyone expected.',
];

const MUSIC = [
  { artist: 'Aurora Fieldworks', album: 'Signal Gardens', year: 2022, genre: 'Electronic', motif: 'dotGrid', accent: ACCENTS.indigo,
    tracks: [['Morning Carrier', 182, [220, 277.18, 329.63]], ['Lattice', 154, [246.94, 311.13, 369.99]], ['Greenhouse Static', 211, [196, 246.94, 293.66]],
      ['Pollen Count', 168, [261.63, 329.63, 392]], ['Night Bloom', 236, [174.61, 220, 261.63]]] },
  { artist: 'The Tidewater Set', album: 'Night Ferry', year: 2019, genre: 'Ambient', motif: 'waves', accent: ACCENTS.teal,
    tracks: [['Departure Bell', 147, [196, 246.94, 293.66]], ['Harbor Lights', 192, [220, 261.63, 329.63]], ['Open Water', 228, [164.81, 207.65, 246.94]],
      ['Starboard', 175, [233.08, 293.66, 349.23]], ['Arrival', 204, [196, 233.08, 293.66]]],
    lyricsTrack: 1 },
];

const LYRICS = [
  'Lanterns on the water, a ferry in the dark',
  'Every light along the pier is someone\'s question mark',
  'I counted all the harbour bells from midnight until two',
  'And every one was ringing out a little bit of you',
  'Hold the rail, the tide is turning',
  'Hold the line, the lamp is burning',
  'Harbor lights, harbor lights',
  'Bring me home tonight',
  'Gulls asleep on the breakwater, rope against the stone',
  'Funny how a crowded deck can make you feel alone',
  'The captain hums a melody he swears he never learned',
  'And somewhere on the shoreline every window light has turned',
  'Hold the rail, the tide is turning',
  'Hold the line, the lamp is burning',
  'Harbor lights, harbor lights',
  'Bring me home tonight',
];

const BOOKS = {
  epub: { title: 'The Lighthouse Keeper\'s Almanac', author: 'Odette Kim-Laurent', year: 2020, motif: 'archDot', accent: ACCENTS.amber,
    chapters: [
      ['The First Lamp', [
        'The almanac begins, as almanacs do, with the weather. On the first night the wind came from the north-east and carried the smell of cold iron across the bay.',
        'The keeper wrote it down in a careful hand: wind north-east, visibility two miles, one ship sighted, no ships answered. Then she trimmed the wick and waited.']],
      ['Tides and Tables', [
        'Each page of the almanac holds a table of tides, and each table holds a small mistake. Nobody noticed for eleven years.',
        'When the error was finally found, it pointed to a sandbar that did not exist on any chart, and to a boat that had been sailing around it the whole time.']],
      ['The Last Entry', [
        'The final entry is dated the night the lamp went dark. It is three lines long and the handwriting is not the keeper\'s.',
        'It reads: all ships home, all lamps lit, nothing left to warn against. And beneath it, in pencil, a single small drawing of a moon.']],
    ] },
  cbz: { title: 'Starfold Courier #1', author: 'Rafael Imre', year: 2023, motif: 'crescent', accent: ACCENTS.rose, pages: 8 },
};

const PHOTOS = [
  ['Breakwater at Dusk', 'waves', ACCENTS.sky], ['Orchard Rows', 'skyline', ACCENTS.emerald], ['Signal Tower', 'sunStripes', ACCENTS.amber],
  ['Night Market', 'dotGrid', ACCENTS.rose], ['Tidal Pools', 'rings', ACCENTS.teal], ['Old Observatory', 'crescent', ACCENTS.indigo],
  ['Glasshouse', 'archDot', ACCENTS.violet], ['Ferry Terminal', 'nestedSquares', ACCENTS.sky],
];

/** Live TV channels; `category` drives the generated XMLTV schedule. */
const CHANNELS = [
  { id: 'meridian-news', number: '101', name: 'Meridian News', category: 'news', motif: 'rings', accent: ACCENTS.sky },
  { id: 'harbor-one', number: '102', name: 'Harbor One', category: 'series', motif: 'archDot', accent: ACCENTS.teal },
  { id: 'orbit-sports', number: '103', name: 'Orbit Sports', category: 'sports', motif: 'diagonal', accent: ACCENTS.amber },
  { id: 'lantern-kids', number: '104', name: 'Lantern Kids', category: 'kids', motif: 'crescent', accent: ACCENTS.rose },
  { id: 'static-cinema', number: '105', name: 'Static Cinema', category: 'movie', motif: 'nestedSquares', accent: ACCENTS.violet },
  { id: 'fieldnotes', number: '106', name: 'Fieldnotes', category: 'series', motif: 'dotGrid', accent: ACCENTS.emerald },
  { id: 'tidewater-music', number: '107', name: 'Tidewater Music', category: 'series', motif: 'waves', accent: ACCENTS.indigo },
  { id: 'northline-weather', number: '108', name: 'Northline Weather', category: 'news', motif: 'sunStripes', accent: ACCENTS.sky },
];

/** Programme pools per category: [title, minutes, description, isEpisodic]. */
const PROGRAMS = {
  news: [
    ['Meridian Tonight', 60, 'The evening\'s headlines from the harbour district and beyond, with weather and transport updates.', false],
    ['First Light Briefing', 30, 'A fast morning round-up of overnight stories, markets and the day ahead.', false],
    ['The Coastal Desk', 30, 'Reporters from up and down the coast on fisheries, ferries and local politics.', false],
    ['Northline Forecast', 30, 'Detailed regional forecast with tide tables and a look at the week ahead.', false],
    ['World at Noon', 60, 'International news, analysis and interviews.', false],
  ],
  series: [
    ['Harborlight', 60, 'Guests at the lighthouse hotel uncover another clue about the missing keeper.', true],
    ['The Cartographers', 30, 'The surveying team argues over where, exactly, the town ends.', true],
    ['Kepler Night Shift', 60, 'The night crew investigates a power fault in the lower decks.', true],
    ['Kitchen Atlas', 30, 'A travelling cook recreates one regional dish from memory and a single photograph.', true],
    ['Small Engines', 30, 'Restoring forgotten machines one bolt at a time.', true],
    ['Quiet Rooms', 60, 'An architect tours homes designed around silence.', true],
    ['Studio Tidewater', 60, 'Live sessions from the harbour-side studio.', true],
  ],
  sports: [
    ['Orbit League Football', 120, 'Live coverage of tonight\'s match from Copperfield Stadium.', false],
    ['Harbour Regatta Live', 180, 'The coastal sailing regatta, with commentary from the committee boat.', false],
    ['Sportsdesk', 30, 'Results, highlights and reaction from across the leagues.', false],
    ['Night Cycling Classic', 120, 'The floodlit criterium around the old docks.', false],
  ],
  kids: [
    ['Paper Rocket Club', 30, 'The club builds a rocket from cardboard tubes and launches it from the school roof.', true],
    ['Moonbeam and Moss', 30, 'Two friends from the forest learn why the moon changes shape.', true],
    ['Lantern Tales', 30, 'Storytime with puppets and lanterns.', true],
    ['Build It Small', 30, 'Tiny models, big ideas.', true],
  ],
  movie: [
    ['Silver Meridian', 120, 'A survey pilot finds a signal repeating her own flight logs.', false],
    ['The Long Crossing', 150, 'A cartographer and a stowaway cross an uncharted ocean.', false],
    ['Copper Sky', 120, 'A disgraced surveyor returns to a copper boomtown to testify.', false],
    ['Lantern Season', 90, 'A girl follows a returning paper lantern into the hills.', false],
    ['Northern Static', 120, 'An astronomer decodes a pattern hidden in auroral noise.', false],
  ],
};
const CATEGORY_LABEL = { news: 'News', series: 'Series', sports: 'Sports', kids: 'Kids', movie: 'Movie' };

const USERS = [
  { name: 'Moonstone', admin: true, accent: ACCENTS.indigo, motif: 'crescent' },
  { name: 'Alex', admin: false, accent: ACCENTS.teal, motif: 'rings' },
  { name: 'Sam', admin: false, accent: ACCENTS.rose, motif: 'archDot' },
];

/** User data seeded for the admin (by title). */
const ADMIN_STATE = {
  resume: [
    { type: 'Movie', title: 'Silver Meridian', fraction: 0.35 },
    { type: 'Movie', title: 'Northern Static', fraction: 0.70 },
    { type: 'Episode', series: 'Harborlight', season: 1, episode: 3, fraction: 0.50 },
  ],
  played: [
    { type: 'Movie', title: 'Field Notes from Orbit' },
    { type: 'Movie', title: 'The Long Crossing' },
    { type: 'Episode', series: 'Harborlight', season: 1, episode: 1 },
    { type: 'Episode', series: 'Harborlight', season: 1, episode: 2 },
    { type: 'Episode', series: 'The Cartographers', season: 1, episode: 1 },
  ],
  favorites: [
    { type: 'Movie', title: 'Paper Satellites' },
    { type: 'Movie', title: 'Lantern Season' },
    { type: 'Series', title: 'The Cartographers' },
    { type: 'MusicAlbum', title: 'Night Ferry' },
  ],
  collection: { name: 'The Coastal Trilogy', titles: ['The Quiet Harbor', 'Low Tide Radio', 'Saltwater Hymn'] },
  playlist: { name: 'Moonstone Picks', titles: ['Paper Satellites', 'Glass Orchard', 'Copper Sky', 'The Ninth Window'] },
};

/** Movie used for the playback OSD scenarios (two audio tracks, two subtitle tracks, chapters). */
const OSD_MOVIE = 'The Quiet Harbor';

function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Filesystem-safe name (keeps spaces and apostrophes, drops path-hostile characters). */
function fsName(s) {
  return s.replace(/[\\/:*?"<>|#]/g, '').trim();
}

module.exports = {
  ACCENTS, MOTIFS, PEOPLE, DIRECTORS, STUDIOS, MOVIES, SHOWS, EPISODE_PLOTS, MUSIC, LYRICS, BOOKS, PHOTOS,
  CHANNELS, PROGRAMS, CATEGORY_LABEL, USERS, ADMIN_STATE, OSD_MOVIE, slug, fsName,
};
