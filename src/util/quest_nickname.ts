/**
 * A friendly name for each Cilia Quest cell, shown first with its index and
 * cell type beside it (Ames 2026-12-01). Made from the sheet's index, so every
 * player sees the same name for a cell, every time, and no two indices share
 * one: each gets its own number below 131,072 (256 x 512 words), then the
 * numbers are shuffled one to one. The sheet keeps its index.
 * Once live, never change a word's place: that would rename cells. (The
 * words were changed once, the day after launch, to be on brand: cool, funny,
 * mysterious; Ames 2026-12-02.)
 */
const FIRST = (
  'Cosmic Quantum Secret Sneaky Midnight Turbo Mystic Stellar Lunar Solar Astral Neon Electric Galactic Atomic Hidden ' +
  'Whispering Stealthy Cryptic Curious Daring Dizzy Dreamy Epic Fabled Fuzzy Giddy Glitchy Groovy Hyper Infinite Jazzy ' +
  'Jumbo Legendary Lucky Magnetic Majestic Mega Mighty Nimble Noble Orbital Prismatic Radiant Rapid Rebel Restless Roaming ' +
  'Royal Sassy Silent Sleepy Slippery Sonic Spicy Spiral Sparkly Supreme Swift Tangled Tiny Twilight Ultra Unruly ' +
  'Velvet Vivid Wandering Warp Wild Wily Wired Wobbly Zany Zen Zippy Ancient Arcane Bold Brave Bubbly ' +
  'Chaotic Cheeky Clever Crafty Cranky Dapper Dazzling Elusive Enchanted Eternal Fancy Fearless Fizzy Flashy Floating Frosty ' +
  'Funky Gentle Giant Glowing Golden Grumpy Humming Icy Invisible Jolly Keen Kinetic Lone Lost Loud Luminous ' +
  'Mellow Merry Misty Moonlit Mythic Nifty Nocturnal Odd Orbiting Peppy Perky Plucky Polar Proud Puzzled Quiet ' +
  'Quirky Radical Rare Rowdy Salty Savvy Scrappy Shifty Shiny Snazzy Sneezy Snoozy Soaring Starlit Stormy Stubborn ' +
  'Sublime Sunny Synaptic Tidal Timeless Tricky Twinkling Uncanny Valiant Vast Wacky Whimsical Wise Witty Woozy Zesty ' +
  'Zigzag Amber Azure Cobalt Crimson Emerald Indigo Jade Ruby Sapphire Silver Violet Copper Chrome Binary Digital ' +
  'Holo Nano Micro Macro Retro Robo Cyber Gamma Delta Omega Alpha Sigma Charmed Bewitched Spellbound Runic ' +
  'Lucid Drifting Dancing Prowling Lurking Dashing Zooming Blazing Buzzing Sizzling Crackling Flickering Shimmering Gleaming Blinking Winking ' +
  'Giggling Grinning Scheming Plotting Napping Yawning Tumbling Twirling Swirling Bouncing Gliding Hovering Tiptoeing Questing Sleuthing Pondering ' +
  'Daydreaming Stargazing Moonwalking Boundless Peculiar Enigmatic Unlikely Improbable Suspicious Dubious Mischievous Notorious Famous Humble Bashful Polite ' +
  'Fierce Feisty Frisky Jaunty Spunky Gallant Heroic Stoic Serene Cozy Toasty Chilly Breezy Gusty Undercover Incognito'
).trim().split(' ');
const SECOND = (
  'Nebula Comet Quasar Pulsar Nova Galaxy Meteor Asteroid Planet Moon Star Orbit Eclipse Aurora Cosmos Rocket ' +
  'Starship Shuttle Satellite Probe Rover Lander Capsule Thruster Beacon Telescope Astronaut Cosmonaut Pilot Captain Voyager Explorer ' +
  'Pioneer Navigator Ranger Scout Drifter Wanderer Nomad Stargazer Moonbeam Sunbeam Starlight Stardust Supernova Wormhole Singularity Horizon ' +
  'Zenith Equinox Solstice Constellation Zodiac Photon Proton Neutron Electron Quark Boson Neutrino Atom Molecule Particle Ion ' +
  'Isotope Plasma Prism Laser Beam Ray Spark Flare Flash Glow Glimmer Shimmer Ember Flame Blaze Neuron ' +
  'Axon Dendrite Synapse Soma Spine Meteorite Cortex Ganglion Bouton Vesicle Receptor Signal Spike Impulse Circuit Network ' +
  'Pathway Arbor Branch Twig Root Sprout Vector Matrix Tensor Pixel Voxel Cipher Code Glitch Algorithm Theorem ' +
  'Paradox Enigma Riddle Puzzle Mystery Legend Myth Fable Rumor Whisper Echo Mirage Illusion Dream Vision Oracle ' +
  'Prophet Sage Wizard Sorcerer Mage Alchemist Enchanter Conjurer Illusionist Magician Seer Druid Bard Knight Paladin Rogue ' +
  'Ninja Samurai Pirate Viking Bandit Outlaw Detective Sleuth Spy Agent Inspector Professor Doctor Scientist Inventor Engineer ' +
  'Mechanic Tinkerer Hacker Robot Android Cyborg Droid Automaton Gizmo Gadget Widget Doohickey Thingamajig Contraption Machine Engine ' +
  'Turbine Reactor Generator Dynamo Capacitor Resistor Transistor Antenna Radar Sonar Compass Sextant Astrolabe Hourglass Pendulum Lantern ' +
  'Candle Torch Crystal Gem Jewel Diamond Opal Pearl Amulet Talisman Relic Artifact Rune Scroll Tome Potion ' +
  'Elixir Spell Charm Wand Staff Cauldron Orb Portal Gateway Labyrinth Maze Tower Castle Citadel Fortress Temple ' +
  'Pyramid Sphinx Obelisk Monolith Dragon Phoenix Griffin Unicorn Pegasus Kraken Hydra Yeti Sasquatch Gremlin Goblin Gnome ' +
  'Pixie Sprite Fairy Imp Golem Djinn Genie Mermaid Leviathan Chimera Wyvern Otter Badger Wombat Platypus Narwhal ' +
  'Axolotl Capybara Lemur Llama Alpaca Panda Koala Sloth Penguin Puffin Pelican Owl Raven Falcon Hawk Heron ' +
  'Flamingo Toucan Parrot Hummingbird Firefly Dragonfly Beetle Moth Butterfly Bumblebee Cricket Mantis Octopus Squid Jellyfish Seahorse ' +
  'Starfish Manatee Dolphin Orca Walrus Seal Fox Wolf Lynx Tiger Panther Jaguar Cheetah Leopard Ocelot Raccoon ' +
  'Possum Hedgehog Porcupine Armadillo Pangolin Chameleon Gecko Iguana Salamander Newt Tadpole Frog Toad Turtle Tortoise Gopher ' +
  'Marmot Chipmunk Squirrel Hamster Ferret Weasel Mongoose Meerkat Aardvark Anteater Tapir Yak Bison Moose Elk Gazelle ' +
  'Antelope Giraffe Hippo Rhino Mammoth Dinosaur Raptor Triceratops Pterodactyl Waffle Pancake Noodle Dumpling Pretzel Bagel Biscuit ' +
  'Muffin Cupcake Donut Cookie Brownie Pickle Burrito Taco Nacho Pizza Meatball Nugget Potato Turnip Radish Pumpkin ' +
  'Avocado Mango Papaya Coconut Pineapple Kiwi Banana Cherry Peach Plum Lemon Lime Kumquat Blueberry Marshmallow Jellybean ' +
  'Gumdrop Lollipop Popcorn Peanut Pistachio Cashew Walnut Pecan Acorn Mushroom Truffle Omelet Crouton Sprinkle Pudding Custard ' +
  'Sundae Milkshake Smoothie Espresso Latte Mocha Cocoa Sock Mitten Slipper Sneaker Pajama Teapot Kettle Spatula Whisk ' +
  'Spoon Toaster Blender Banjo Ukulele Kazoo Tuba Bongo Tambourine Accordion Xylophone Trombone Bagpipe Yoyo Kite Balloon ' +
  'Bubble Marble Pebble Boulder Snowball Snowflake Icicle Avalanche Glacier Volcano Geyser Tornado Cyclone Typhoon Monsoon Thunder ' +
  'Lightning Raincloud Rainbow Sunrise Sunset Dawn Dusk Admiral Commander Emperor Empress King Queen Prince Princess Duke ' +
  'Duchess Baron Jester Juggler Acrobat Daredevil Champion Hero Sidekick Mastermind Genius Prodigy Maverick Renegade Trickster Prankster ' +
  'Rascal Scoundrel Scallywag Goofball Doodle Wiggle Giggle Hiccup Sneeze Snooze Yawn Shrug Wink Whistle Rumble Tumble ' +
  'Ruckus Shenanigan Hullabaloo Kerfuffle Brouhaha Hubbub Mischief Whimsy Jamboree Fiesta Carnival Parade Odyssey Quest Voyage Journey'
).trim().split(' ');
/** Where each kind of index starts, and how many numbers it has ("F9011" is
 *  F, "F9572a" is Fa). From 122,880 up is for any index not of these kinds. */
const ROOM: Record<string, [number, number]> = {
  A: [0, 2048], B: [2048, 2048], C: [4096, 2048], D: [6144, 2048], E: [8192, 8192], G: [16384, 8192], H: [24576, 16384], F: [40960, 32768],
  Fa: [73728, 16384], Ga: [90112, 8192], Ea: [98304, 8192], Ha: [106496, 8192], Aa: [114688, 2048], Ba: [116736, 2048], Ca: [118784, 2048], Da: [120832, 2048],
};
export function questNumber(index: string): number {
  const s = String(index).trim();
  const m = /^([A-H])(\d+)(a?)$/.exec(s), room = m && ROOM[m[1] + m[3]];
  if (m && room && Number(m[2]) < room[1]) return room[0] + Number(m[2]);
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return 122880 + ((h >>> 0) % 8192);
}
export function questNickname(index: string): string {
  // Each step keeps all 131,072 numbers apart.
  let n = questNumber(index);
  for (const k of [0x9e35, 0x1b873, 0x16a6b]) { n = Math.imul(n, k | 1) & 0x1ffff; n ^= n >>> 9; }
  return `${FIRST[n & 255]} ${SECOND[n >>> 8]}`;
}
