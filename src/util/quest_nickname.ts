/**
 * A friendly name for each Cilia Quest cell, shown first with its index and
 * cell type beside it (Ames 2026-12-01). Made from the sheet's index, so every
 * player sees the same name for a cell, every time, and no two indices share
 * one: each gets its own number below 131,072 (256 x 512 words), then the
 * numbers are shuffled one to one. The sheet keeps its index.
 * Once live, never change a word's place: that would rename cells.
 */
const FIRST = (
  'Sunny Cosmic Bubbly Dazzling Breezy Lucky Merry Nimble Starlit Velvet Golden Twirly Fizzy Glowing Happy Jolly ' +
  'Lunar Mellow Orbiting Peppy Quantum Radiant Snappy Turbo Upbeat Vivid Whirling Zippy Astral Bouncy Crystal Dancing ' +
  'Electric Floating Giggly Humming Jazzy Kindly Leaping Magic Neon Opal Playful Quirky Rosy Sparkly Tiny Ultra ' +
  'Warm Zesty Azure Bright Coral Dreamy Emerald Frosty Gleaming Hopeful Iris Jade Silver Solar Swift Wandering ' +
  'Adventurous Airy Amber Amazing Aqua Artful Beaming Blissful Blooming Blue Bold Brave Brilliant Brisk Bronze Buoyant ' +
  'Calm Carefree Caring Celestial Charming Cheerful Cheery Chipper Clever Cobalt Colorful Comfy Copper Cozy Crafty Crimson ' +
  'Curious Dapper Daring Dashing Delightful Dynamic Eager Earnest Easygoing Elegant Enchanted Energetic Epic Fabled Fancy Fantastic ' +
  'Fearless Festive Fiery Flashy Fluttery Flying Fortunate Friendly Frolicking Galactic Gallant Gentle Giddy Glittery Glorious Glossy ' +
  'Graceful Grand Grateful Green Grinning Groovy Harmonic Heroic Honest Hovering Iconic Imaginative Indigo Ingenious Inspired Intrepid ' +
  'Inventive Iridescent Jaunty Jovial Joyful Jubilant Jumping Lavender Legendary Lilac Lively Lofty Loyal Luminous Lyrical Magenta ' +
  'Magnetic Majestic Marvelous Mighty Minty Misty Musical Nifty Noble Oceanic Painted Pastel Peaceful Pearly Perky Photonic ' +
  'Plucky Polar Polished Prancing Prismatic Proud Purple Quick Roaming Royal Ruby Sapphire Scarlet Serene Shimmering Shiny ' +
  'Singing Skipping Skyward Smiling Snowy Soaring Sonic Speedy Spinning Splendid Spirited Stellar Striped Summery Surfing Swinging ' +
  'Teal Thankful Thoughtful Topaz Tranquil Tropical Trusty Turquoise Twinkling Valiant Vibrant Waltzing Wavy Whimsical Whistling Windy ' +
  'Winged Winning Wise Witty Wonderful Wondrous Yellow Zany Zooming Sprightly Sublime Sweeping Snug Sparkling Speckled Spotted ' +
  'Dotted Dewy Cheering Chiming Climbing Cruising Drifting Gliding Juggling Laughing Marching Paddling Sailing Sledding Tumbling Yodeling '
).trim().split(' ');
const SECOND = (
  'Comet Nebula Otter Lantern Rocket Firefly Pebble Voyager Acorn Beacon Cricket Dolphin Explorer Fern Galaxy Hummingbird ' +
  'Island Jellyfish Kite Lagoon Meteor Narwhal Orchid Puffin Quasar Robin Satellite Tulip Unicorn Willow Zephyr Aurora ' +
  'Butterfly Cloud Dragonfly Echo Fountain Gadget Harbor Igloo Jukebox Koala Lemur Moonbeam Nova Octopus Panda Pulsar ' +
  'Rainbow Seahorse Starfish Sundial Teapot Trumpet Turtle Urchin Walrus Waterfall Wizard Yo-Yo Zebra Compass Marble Albatross ' +
  'Alpaca Anchor Anemone Angelfish Antelope Apricot Aquarium Arcade Archway Armadillo Asteroid Astronaut Atlas Atoll Avocado Axolotl ' +
  'Badger Bagel Bagpipe Balcony Balloon Bamboo Bandicoot Banjo Barnacle Basil Basket Bassoon Bayou Bear Begonia Biscuit ' +
  'Bison Blossom Bluebell Bluebird Boat Bobcat Bongo Bonsai Bookshop Bouquet Breeze Bridge Brook Bubble Bugle Bumblebee ' +
  'Bungalow Bunny Cabin Cactus Camel Camellia Campfire Canary Candle Canoe Canopy Canyon Capybara Caravan Cardinal Caribou ' +
  'Carousel Carrot Cascade Castle Catamaran Caterpillar Cedar Cello Chalet Chameleon Chandelier Chariot Cheetah Cherry Chestnut Chickadee ' +
  'Chinchilla Chipmunk Chorus Cinnamon Clarinet Clementine Clover Cobbler Coconut Cockatoo Confetti Constellation Cookie Cottage Cosmos Coyote ' +
  'Crane Crayon Crescent Crocus Crown Cuckoo Cupcake Cymbal Cypress Daffodil Dahlia Daisy Dandelion Dawn Daydream Deer ' +
  'Delta Dewdrop Dingo Dinosaur Domino Doodle Dove Dragon Drum Duckling Dumpling Dune Eagle Easel Eclipse Elephant ' +
  'Ember Equinox Estuary Falcon Feather Ferret Festival Fiddle Fiesta Finch Fjord Flamingo Flute Forest Fox Foxglove ' +
  'Frog Galleon Gannet Garden Gardenia Garland Gazebo Gazelle Gecko Gemstone Geode Geranium Gerbil Geyser Gibbon Giraffe ' +
  'Glacier Glider Globe Glowworm Goldfinch Goldfish Gondola Gopher Grape Grasshopper Grove Guitar Guppy Hamlet Hammock Hamster ' +
  'Harmonica Harmony Harp Hazelnut Hedgehog Heron Hibiscus Hickory Highland Hippo Honeybee Honeycomb Honeydew Horizon Hyacinth Ibis ' +
  'Iguana Impala Jackrabbit Jaguar Jasmine Jay Jellybean Jigsaw Journey Jubilee Juniper Kangaroo Kayak Kazoo Kestrel Kettle ' +
  'Kingfisher Kiwi Kookaburra Ladybug Lark Laurel Lemon Lemonade Leopard Library Lighthouse Lily Lime Lion Lizard Llama ' +
  'Locket Lotus Lullaby Lynx Macaw Magnet Magnolia Magpie Mallard Manatee Mandolin Mango Mantis Maple Maraca Marigold ' +
  'Marimba Marmot Marshmallow Meadow Meerkat Melody Minnow Mirage Mitten Mockingbird Mongoose Monsoon Moose Mosaic Moss Mountain ' +
  'Muffin Mushroom Mustang Nautilus Nectarine Newt Nightingale Noodle Notebook Nutmeg Oak Oasis Oboe Observatory Ocarina Ocean ' +
  'Ocelot Okapi Olive Orange Orbit Orca Origami Oriole Osprey Ostrich Owl Pagoda Paintbrush Palette Pancake Pangolin ' +
  'Pansy Papaya Paprika Parade Parachute Parakeet Parrot Parsley Peacock Pearl Pelican Penguin Peony Pepper Petal Petunia ' +
  'Pheasant Photon Piano Piccolo Picnic Pinecone Pineapple Pinwheel Pistachio Planet Platypus Plover Polliwog Pony Popcorn Poppy ' +
  'Porcupine Porpoise Postcard Prairie Pretzel Primrose Prism Pumpkin Puzzle Pyramid Quail Quartz Quetzal Quill Quilt Quokka ' +
  'Rabbit Raccoon Radish Raft Raindrop Raspberry Reef Reindeer Ribbon River Rooster Rosebud Rosemary Saffron Sailboat Salamander ' +
  'Sandcastle Sandpiper Saturn Saxophone Scallop Scooter Seagull Seal Seashell Sequoia Shamrock Skipper Skylark Sleigh Sloth Snapdragon ' +
  'Snowball Snowdrop Snowflake Snowman Solstice Sonata Songbird Sparrow Spaceship Spruce Squirrel Stardust Starling Stingray Stork Strawberry ' +
  'Stream Submarine Summit Sunbeam Sundae Sunfish Sunflower Sunrise Sunset Surfboard Swallow Swan Sycamore Symphony Tambourine Tangerine ' +
  'Tapestry Tapir Telescope Terrace Thicket Thimble Thistle Thunderbolt Tiger Tortoise Toucan Trampoline Treasure Treehouse Trolley Trombone ' +
  'Trout Truffle Tugboat Twilight Ukulele Umbrella Valley Vanilla Viola Violin Waffle Wagon Walnut Warbler Watermelon Whale ' +
  'Whirligig Whisper Windmill Wisteria Wolf Wombat Woodpecker Wren Xylophone Yarrow Zeppelin Zinnia Zucchini Skyrocket Moonstone Sparkler '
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
