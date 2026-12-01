/**
 * A friendly name for each Cilia Quest cell (Ames 2026-12-01: "F9011, H23" says
 * nothing to a player). Made from the sheet's index, so every player sees the
 * same name for a cell, every time. The sheet keeps its index.
 * Never reorder or add to these lists: that would rename every cell.
 */
const FIRST = [
  'Sunny', 'Cosmic', 'Bubbly', 'Dazzling', 'Breezy', 'Lucky', 'Merry', 'Nimble', 'Starlit', 'Velvet', 'Golden', 'Twirly', 'Fizzy', 'Glowing', 'Happy', 'Jolly',
  'Lunar', 'Mellow', 'Orbiting', 'Peppy', 'Quantum', 'Radiant', 'Snappy', 'Turbo', 'Upbeat', 'Vivid', 'Whirling', 'Zippy', 'Astral', 'Bouncy', 'Crystal', 'Dancing',
  'Electric', 'Floating', 'Giggly', 'Humming', 'Jazzy', 'Kindly', 'Leaping', 'Magic', 'Neon', 'Opal', 'Playful', 'Quirky', 'Rosy', 'Sparkly', 'Tiny', 'Ultra',
  'Warm', 'Zesty', 'Azure', 'Bright', 'Coral', 'Dreamy', 'Emerald', 'Frosty', 'Gleaming', 'Hopeful', 'Iris', 'Jade', 'Silver', 'Solar', 'Swift', 'Wandering',
];
const SECOND = [
  'Comet', 'Nebula', 'Otter', 'Lantern', 'Rocket', 'Firefly', 'Pebble', 'Voyager', 'Acorn', 'Beacon', 'Cricket', 'Dolphin', 'Explorer', 'Fern', 'Galaxy', 'Hummingbird',
  'Island', 'Jellyfish', 'Kite', 'Lagoon', 'Meteor', 'Narwhal', 'Orchid', 'Puffin', 'Quasar', 'Robin', 'Satellite', 'Tulip', 'Unicorn', 'Violet', 'Willow', 'Zephyr',
  'Aurora', 'Butterfly', 'Cloud', 'Dragonfly', 'Echo', 'Fountain', 'Gadget', 'Harbor', 'Igloo', 'Jukebox', 'Koala', 'Lemur', 'Moonbeam', 'Nova', 'Octopus', 'Panda',
  'Pulsar', 'Rainbow', 'Seahorse', 'Starfish', 'Sundial', 'Teapot', 'Trumpet', 'Turtle', 'Urchin', 'Walrus', 'Waterfall', 'Wizard', 'Yo-Yo', 'Zebra', 'Compass', 'Marble',
];
export function questNickname(index: string): string {
  let h = 2166136261;
  for (const c of String(index).trim().toUpperCase()) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; h >>>= 0;
  return `${FIRST[h & 63]} ${SECOND[(h >>> 6) & 63]}`;
}
