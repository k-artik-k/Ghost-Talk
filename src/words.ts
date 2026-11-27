import { randomInt } from './protocol';

// Curated 1,000+ unambiguous, easy-to-type 3-6 letter words across 4 thematic groups:
// elements/materials, nature, tech/cipher, abstract/mood
const RAW_WORDS = [
  // Elements & Materials (256)
  'acid', 'agate', 'air', 'alloy', 'alum', 'amber', 'argon', 'ash', 'ashen', 'atom',
  'brass', 'brick', 'brim', 'brine', 'bronze', 'chalk', 'char', 'chert', 'clay', 'coal',
  'cobalt', 'coke', 'copper', 'coral', 'core', 'crust', 'dust', 'earth', 'ebony', 'ember',
  'ether', 'feld', 'fiber', 'film', 'fire', 'flint', 'flux', 'foam', 'foil', 'frost',
  'fume', 'galena', 'gas', 'gem', 'glass', 'gold', 'grain', 'grit', 'gypsum', 'halite',
  'haze', 'heat', 'helium', 'ice', 'indigo', 'ink', 'ion', 'iron', 'ivory', 'jade',
  'jasper', 'jet', 'kaolin', 'krypt', 'lava', 'lead', 'lime', 'linen', 'lith', 'magma',
  'marble', 'matte', 'metal', 'mica', 'mist', 'mold', 'mortar', 'mud', 'myrrh', 'neon',
  'nickel', 'nitre', 'ochre', 'oil', 'onyx', 'opal', 'ore', 'oxide', 'ozone', 'paper',
  'pearl', 'peat', 'pebble', 'pewter', 'plume', 'powder', 'prism', 'pumice', 'pyrite', 'quartz',
  'radon', 'rain', 'resin', 'rime', 'rock', 'rust', 'sable', 'salt', 'sand', 'satin',
  'scoria', 'seam', 'shale', 'shard', 'shell', 'silt', 'silver', 'slag', 'slate', 'slime',
  'sludge', 'smoke', 'snow', 'soap', 'soda', 'soil', 'soot', 'spark', 'spar', 'steam',
  'steel', 'stone', 'sulfur', 'talc', 'tar', 'tin', 'topaz', 'torch', 'tuff', 'vapor',
  'velvet', 'water', 'wax', 'wool', 'xenon', 'zinc', 'zircon', 'amber', 'basalt', 'beryl',
  'bismuth', 'blight', 'bloom', 'bolted', 'borax', 'boulder', 'brash', 'breeze', 'brier', 'brook',
  'bubble', 'burn', 'cinder', 'clink', 'clod', 'cloud', 'clump', 'cobble', 'coil', 'cold',
  'crag', 'cream', 'crisp', 'crumb', 'crystal', 'curd', 'damp', 'dank', 'dew', 'dirt',
  'dross', 'dry', 'dune', 'dusk', 'flake', 'flame', 'flare', 'flash', 'fleck', 'flint',
  'flood', 'flow', 'fluid', 'fog', 'fold', 'forge', 'fount', 'freeze', 'frio', 'froth',
  'fuel', 'fume', 'fuse', 'gale', 'gilt', 'glaze', 'gleam', 'glint', 'gloss', 'glow',
  'glue', 'granite', 'gravel', 'grease', 'grime', 'grout', 'gust', 'hail', 'halo', 'hard',
  'hearth', 'heavy', 'hoar', 'hollow', 'horn', 'humid', 'icicle', 'ignite', 'ingot', 'inlay',
  'kelp', 'kiln', 'knot', 'lac', 'lapis', 'lather', 'leach', 'ledge', 'loam', 'lode',
  'lump', 'luster', 'lye', 'marl', 'mash', 'mass', 'matter', 'melt', 'mesh', 'mire',
  'molten', 'moss', 'muck', 'murk', 'nacre', 'napalm', 'nectar', 'niter', 'nugget', 'ooze',

  // Nature & Landscapes (256)
  'acorn', 'alder', 'alpine', 'apex', 'arbor', 'arch', 'aspen', 'atoll', 'aurora', 'bark',
  'basin', 'bay', 'bayou', 'beach', 'beak', 'bear', 'beech', 'beetle', 'bend', 'birch',
  'bird', 'blade', 'bluff', 'boar', 'bog', 'bough', 'brack', 'branch', 'briar', 'brink',
  'brook', 'brush', 'buck', 'bud', 'burr', 'bush', 'butte', 'cairn', 'cape', 'cavern',
  'cedar', 'chasm', 'cliff', 'clover', 'coast', 'cone', 'copse', 'corm', 'coulee', 'cove',
  'crane', 'creek', 'crest', 'crow', 'crown', 'cypress', 'dale', 'dawn', 'deer', 'dell',
  'delta', 'den', 'depth', 'desert', 'dike', 'dove', 'down', 'drift', 'drop', 'dryad',
  'duck', 'dune', 'eagle', 'eddy', 'elm', 'estuary', 'falcon', 'fall', 'fang', 'fawn',
  'fen', 'fern', 'field', 'finch', 'fir', 'fjord', 'flock', 'flora', 'flower', 'foam',
  'ford', 'forest', 'fork', 'fossil', 'fox', 'frond', 'fungi', 'gale', 'garden', 'gorge',
  'grain', 'grass', 'grave', 'grotto', 'grove', 'gulch', 'gulf', 'gull', 'gust', 'hare',
  'hart', 'haven', 'hawk', 'hazel', 'heath', 'hedge', 'herb', 'herd', 'heron', 'hill',
  'holly', 'holm', 'horizon', 'hound', 'inlet', 'isle', 'islet', 'ivy', 'jackal', 'jay',
  'jungle', 'juniper', 'kelp', 'kestrel', 'knoll', 'lagoon', 'lake', 'larch', 'lark', 'laurel',
  'leaf', 'ledge', 'lichen', 'lily', 'linden', 'loch', 'locust', 'lodge', 'lotus', 'lynx',
  'maple', 'marsh', 'meadow', 'mesa', 'mole', 'moor', 'moraine', 'moss', 'moth', 'mount',
  'mouse', 'mulch', 'nebula', 'nest', 'newt', 'night', 'north', 'oak', 'oasis', 'ocean',
  'olive', 'orbit', 'orchid', 'oriole', 'osprey', 'otter', 'owl', 'palm', 'pass', 'pasture',
  'path', 'peak', 'peat', 'petal', 'pine', 'plain', 'planet', 'plant', 'plover', 'plum',
  'pod', 'point', 'pond', 'poplar', 'prairie', 'precip', 'quail', 'quill', 'rain', 'range',
  'rapid', 'raven', 'reach', 'reed', 'reef', 'ridge', 'rill', 'river', 'roach', 'robin',
  'rook', 'root', 'rose', 'rush', 'sage', 'salmon', 'sedge', 'seed', 'sequoia', 'shade',
  'shoal', 'shore', 'shrub', 'sierra', 'sky', 'slope', 'snag', 'snake', 'snipe', 'snow',
  'soil', 'solar', 'sound', 'source', 'south', 'sparrow', 'spawn', 'spore', 'spring', 'spruce',
  'stag', 'stalk', 'star', 'steppe', 'stern', 'stoat', 'stork', 'strain', 'strand', 'stream',
  'stump', 'summit', 'sun', 'surf', 'swale', 'swamp', 'swan', 'swift', 'talon', 'tarn',

  // Tech, Cipher & Systems (256)
  'abort', 'access', 'ack', 'actor', 'addr', 'aes', 'agent', 'alert', 'alias', 'align',
  'alpha', 'amp', 'anchor', 'anode', 'api', 'arc', 'array', 'ascii', 'assert', 'async',
  'audit', 'auth', 'auto', 'axis', 'backup', 'badge', 'band', 'bank', 'base', 'batch',
  'baud', 'beacon', 'beam', 'beta', 'binary', 'bind', 'bios', 'bit', 'blade', 'blank',
  'block', 'board', 'boot', 'bound', 'branch', 'break', 'bridge', 'buffer', 'bug', 'build',
  'burst', 'bus', 'byte', 'cable', 'cache', 'call', 'cam', 'cast', 'cell', 'chain',
  'chan', 'check', 'chip', 'chunk', 'cipher', 'circuit', 'clamp', 'class', 'clean', 'clear',
  'click', 'client', 'clip', 'clock', 'clone', 'close', 'cluster', 'code', 'codec', 'coil',
  'colon', 'commit', 'comp', 'config', 'const', 'core', 'count', 'crack', 'crash', 'crc',
  'cron', 'crypt', 'ctrl', 'cube', 'cursor', 'cyber', 'cycle', 'daemon', 'data', 'datum',
  'debug', 'decode', 'decrypt', 'def', 'defer', 'delete', 'delta', 'demo', 'dense', 'depth',
  'device', 'dial', 'digest', 'digit', 'diode', 'dir', 'disc', 'disk', 'div', 'domain',
  'dongle', 'dot', 'drain', 'drive', 'driver', 'drop', 'drum', 'dual', 'dump', 'duplex',
  'echo', 'edge', 'edit', 'elf', 'encode', 'end', 'engine', 'entry', 'env', 'epoch',
  'erase', 'error', 'escape', 'eval', 'event', 'exec', 'exit', 'export', 'ext', 'factor',
  'fail', 'fault', 'feed', 'fetch', 'field', 'file', 'filter', 'find', 'fire', 'flag',
  'flash', 'float', 'flood', 'flow', 'flush', 'flux', 'fold', 'font', 'fork', 'form',
  'format', 'frame', 'freq', 'front', 'func', 'fuse', 'gain', 'gamma', 'gate', 'gauge',
  'gear', 'gen', 'glitch', 'global', 'graph', 'grid', 'ground', 'group', 'guard', 'guide',
  'hack', 'halt', 'handle', 'hard', 'hash', 'head', 'header', 'heap', 'hertz', 'hex',
  'hidden', 'hide', 'hint', 'hook', 'hop', 'host', 'hub', 'hunk', 'hyper', 'icon',
  'id', 'idle', 'image', 'import', 'index', 'info', 'init', 'inline', 'inner', 'input',
  'insert', 'int', 'intel', 'inter', 'invert', 'io', 'ip', 'irq', 'iso', 'item',
  'iter', 'jack', 'jam', 'java', 'join', 'json', 'jump', 'kernel', 'key', 'keygen',
  'kill', 'kilo', 'kit', 'label', 'lag', 'lan', 'laser', 'latch', 'layer', 'leak',
  'lease', 'led', 'left', 'len', 'lens', 'level', 'lexer', 'lib', 'limit', 'line',

  // Abstract, Ghost & Mood (256)
  'absent', 'abyss', 'ache', 'acute', 'adept', 'adrift', 'aegis', 'aeon', 'afar', 'after',
  'agile', 'ajar', 'akin', 'alert', 'alias', 'aloof', 'alpha', 'altar', 'alter', 'amiss',
  'among', 'ample', 'angel', 'anger', 'angle', 'anima', 'annul', 'ante', 'antic', 'anvil',
  'apart', 'apex', 'apnea', 'apt', 'arcan', 'arch', 'ardent', 'area', 'arena', 'argue',
  'arise', 'arm', 'armor', 'aroma', 'arrow', 'arson', 'art', 'aside', 'askew', 'asleep',
  'aspect', 'assay', 'asset', 'astral', 'asylum', 'atlas', 'atone', 'attic', 'audio', 'augur',
  'aura', 'austere', 'avail', 'aver', 'avert', 'avid', 'avoid', 'await', 'awake', 'award',
  'aware', 'awash', 'away', 'awful', 'awry', 'axiom', 'axon', 'azure', 'babel', 'back',
  'badge', 'baffle', 'bail', 'bait', 'bake', 'bald', 'bale', 'balm', 'ban', 'banal',
  'band', 'bane', 'bang', 'banish', 'bank', 'bar', 'barb', 'bard', 'bare', 'bark',
  'baron', 'barren', 'base', 'bash', 'basic', 'bask', 'bass', 'bastion', 'batch', 'bate',
  'bathe', 'baton', 'battle', 'bawl', 'beacon', 'bead', 'beam', 'bean', 'bear', 'beast',
  'beat', 'beck', 'bed', 'beef', 'been', 'beer', 'beet', 'before', 'began', 'begin',
  'begun', 'behind', 'being', 'belay', 'belch', 'belief', 'bell', 'belly', 'below', 'belt',
  'bemoan', 'bench', 'bend', 'beneath', 'bent', 'bereft', 'berth', 'beset', 'best', 'bet',
  'beta', 'betray', 'better', 'bevel', 'beyond', 'bias', 'bide', 'bid', 'bight', 'bike',
  'bile', 'bill', 'bind', 'binge', 'biome', 'biped', 'birth', 'bit', 'bite', 'bitter',
  'black', 'blade', 'blame', 'bland', 'blank', 'blare', 'blast', 'blaze', 'bleak', 'bleat',
  'bleed', 'blend', 'bless', 'blew', 'blight', 'blind', 'blink', 'blip', 'bliss', 'blitz',
  'bloat', 'blob', 'bloc', 'block', 'bloke', 'blond', 'blood', 'bloom', 'blot', 'blow',
  'blue', 'bluff', 'blunt', 'blur', 'blurt', 'blush', 'boar', 'board', 'boast', 'boat',
  'bode', 'body', 'bogey', 'boggle', 'boil', 'bold', 'bolt', 'bomb', 'bond', 'bone',
  'bonus', 'book', 'boom', 'boon', 'boor', 'boost', 'boot', 'booth', 'booty', 'booze',
  'bore', 'born', 'borne', 'borrow', 'bosom', 'boss', 'both', 'bother', 'bottle', 'bottom',
  'bough', 'bought', 'bounce', 'bound', 'bout', 'bow', 'bowel', 'bowl', 'box', 'boxer',
  'brace', 'brag', 'braid', 'brain', 'brake', 'bran', 'brand', 'brash', 'brat', 'brave',
];

// Deduplicate and enforce 3-6 char lowercase alpha words
export const WORD_LIST: readonly string[] = Array.from(
  new Set(
    RAW_WORDS.map((w) => w.toLowerCase().trim()).filter((w) => /^[a-z]{3,6}$/.test(w))
  )
);

export const WORD_SET: ReadonlySet<string> = new Set(WORD_LIST);

export function generateRoomCode(): string {
  const words: string[] = [];
  for (let i = 0; i < 4; i++) {
    words.push(WORD_LIST[randomInt(WORD_LIST.length)]);
  }
  return words.join('-');
}

export function normalizeRoomCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const cleaned = input.trim().toLowerCase();
  const parts = cleaned.split('-');
  if (parts.length !== 4) return null;
  for (const part of parts) {
    if (!/^[a-z]{3,8}$/.test(part)) return null;
  }
  return parts.join('-');
}

export function isKnownRoomCode(code: string): boolean {
  const parts = code.split('-');
  return parts.length === 4 && parts.every((p) => WORD_SET.has(p));
}
