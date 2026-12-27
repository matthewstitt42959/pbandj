// "The Last Line": seven bosses in a row, told as one train ride. Each stop is a recipe like
// a player-made boss, plus its own words. The place names come from the World Wiki; the
// keepers and what happens to them are this story's own.
import { STORY_STOPS } from '../../server/bossRecipe';
import { CONDUCTOR } from './bossBattle';
import { forgeBoss } from './bossForge';

export const STORY = {
  title: 'The Last Line',
  opening: [
    'Nobody knew what the train was for. It ran around the edge of Kimeria and it never stopped.',
    'Last night it stopped in your town. By morning every house was empty and every table was still set. On yours was a ticket with your name on it. Seven stops. One way.',
  ],
  rules: 'Every stop has a keeper. Beat the keeper and your ticket gets punched. Lose and you wake up on the same platform.',
  lost: 'You wake up on the same platform. The ticket is still in your hand.',
};

// `odds` is how often the best play should win. The ride gets harder as it goes.
const KEEPERS = [
  {
    key: 'shift-boss', place: 'Mid-Michigan', odds: 0.6,
    recipe: {
      name: 'The Shift Boss', intro: 'He has watched this line for thirty years. He has not blinked.', words: 'he',
      body: 'armour', head: 'helm', colour: 'red', scene: 'factory', guard: 'eye', style: 'brute',
      strike: { name: 'Rivet Hammer', type: 'bludgeoning' }, wave: { name: 'Furnace Breath', type: 'fire' }, big: { name: 'Shutdown', type: 'thunder' },
    },
    text: {
      enter: 'The Shift Boss steps off the line. It keeps moving without him.', phase: 'A whistle blows. "Overtime," says the Shift Boss.',
      win: 'The Shift Boss sits down. The line stops.', lose: '"Same time tomorrow," he says.',
    },
    arrive: [
      'The plant closed before the Collapse. Tonight every furnace is lit, and car bodies ride the line with nobody building them.',
      'The man in charge holds up an eye the size of a fist, so he can watch you while he watches the work. "You\'re late," he says.',
    ],
    after: [
      'He sits down on a crate and shuts his own eyes for the first time in thirty years.',
      '"I beat the keeper before me," he says. "I thought that meant I could go home." He punches your ticket.',
    ],
  },
  {
    key: 'mother-cypress', place: 'Louisiana', odds: 0.55,
    recipe: {
      name: 'Mother Cypress', intro: 'She keeps her heart outside, where she can see it.', words: 'she',
      body: 'robe', head: 'hood', colour: 'green', scene: 'swamp', guard: 'heart', style: 'patient',
      strike: { name: 'Reaping Hook', type: 'slashing' }, wave: { name: 'Black Water', type: 'poison' }, big: { name: 'High Water', type: 'cold' },
    },
    text: {
      enter: 'Mother Cypress comes up between the trees. The water does not move.', phase: 'The water starts to rise. "Stay," says Mother Cypress. "Everyone stays."',
      win: 'Mother Cypress lets go. The water goes down.', lose: '"There now," she says. "Sleep."',
    },
    arrive: [
      'The train stops where the rails go under water. This is meant to be the safe part of the world, but the one lit house out here has nobody in it.',
      'She is holding a heart grown over with thorns. It is still beating. "I kept it where nobody could break it," she says.',
    ],
    after: [
      'The thorns let go, and the heart slows down to something like peace.',
      '"My children got on that train," she says. "I got on after them. He told me I could look for as long as I liked." She punches your ticket with a thorn. "Find out who is driving. Then look closer."',
    ],
  },
  {
    key: 'toll-keeper', place: 'An enclave in the Northeast', odds: 0.52,
    recipe: {
      name: 'The Toll Keeper', intro: 'Everyone pays. It has never once given the right change.', words: 'it',
      body: 'coat', head: 'raven', colour: 'black', scene: 'forest', guard: 'lantern', style: 'liar',
      strike: { name: 'Beak', type: 'piercing' }, wave: { name: 'Black Feathers', type: 'necrotic' }, big: { name: 'The Toll', type: 'psychic' },
    },
    text: {
      enter: 'The Toll Keeper closes the gate behind you.', phase: 'The Toll Keeper counts your fingers. "The price went up."',
      win: 'The Toll Keeper drops the lantern. The gate swings open.', lose: '"Paid in full," it says.',
    },
    arrive: [
      'The houses here were grown, not built, and the only road through them has a gate on it.',
      'Something with a raven\'s head is leaning there. It carries a railway lantern that does not belong to it. "Most people lie about what they have," it says. It is a liar too. Watch the air.',
    ],
    after: [
      '"He gave me this lantern," says the Toll Keeper. "It was his old one. When the rails hum, believe him. When they are silent, do not."',
      'It punches your ticket and charges you nothing. This seems to hurt more than the fight did.',
    ],
  },
  {
    key: 'old-king', place: 'The western fiefdoms', odds: 0.5,
    recipe: {
      name: 'The Old King', intro: 'It was here before the rips. It was here before the hills.', words: 'it',
      body: 'beast', head: 'rex', colour: 'green', scene: 'canyon', guard: 'heart', style: 'storm',
      strike: { name: 'Jaws', type: 'piercing' }, wave: { name: 'Stampede', type: 'thunder' }, big: { name: 'Extinction', type: 'fire' },
    },
    text: {
      enter: 'The Old King lowers its head to look at you. It takes a while.', phase: 'The Old King ROARS. Somewhere behind you a hill falls down.',
      win: 'The Old King sits down, the way a mountain would.', lose: 'The Old King has already forgotten you.',
    },
    arrive: [
      'Out west the land belongs to the dinosaurs, and the dinosaurs belong to this one. The train does not slow down for this stop. You are pushed.',
      'The King is holding a heart wrapped in thorns. You do not want to know whose.',
    ],
    after: [
      'It is not dead. It is only tired of you. Down its side is a long scar the width of a train, and the train is the one that turned back.',
      'So he can be hurt. The King bites a hole in your ticket. That counts.',
    ],
  },
  {
    key: 'mayor', place: 'New York City', odds: 0.48,
    recipe: {
      name: 'The Mayor of Nobody', intro: 'He won in a landslide. There was no one left to vote against him.', words: 'he',
      body: 'coat', head: 'flame', colour: 'purple', scene: 'city', guard: 'eye', style: 'liar',
      strike: { name: 'Handshake', type: 'bludgeoning' }, wave: { name: 'Gas Main', type: 'fire' }, big: { name: 'Blackout', type: 'lightning' },
    },
    text: {
      enter: 'The Mayor of Nobody waves to a crowd that is not there.', phase: 'Every light in the city turns to look at you. "I demand a recount," says the Mayor.',
      win: 'The Mayor burns down to a pilot light. One by one, the windows go dark.', lose: '"Thank you for your support," he says.',
    },
    arrive: [
      'Nobody comes back from New York. The lights are on in every window and there is no one behind any of them.',
      'The man with the burning head carries an eye that looks out of all those windows at once. "Eight million," he says. "I am still counting."',
    ],
    after: [
      '"They all got on," he says. "The whole city, in one night. I went after them, and I won, and he offered me a job."',
      '"I said I would wait here instead, in case they came back." He punches your ticket with one hot finger. "He will offer you one too."',
    ],
  },
  {
    key: 'last-passenger', place: 'Aboard the train', odds: 0.45,
    recipe: {
      name: 'The Last Passenger', intro: 'First class. She has the whole carriage to herself.', words: 'she',
      body: 'robe', head: 'skull', colour: 'white', scene: 'carriage', guard: 'mirror', style: 'patient',
      strike: { name: 'Hat Pin', type: 'piercing' }, wave: { name: 'Cold Tea', type: 'cold' }, big: { name: 'A Hundred Years', type: 'necrotic' },
    },
    text: {
      enter: 'The Last Passenger puts down her cup and stands.', phase: 'The lamps go out, one carriage at a time. "You remind me of me," she says.',
      win: 'The Last Passenger turns the mirror face down.', lose: '"Better here than up front," she says, and she means it kindly.',
    },
    arrive: [
      'You do not get off this time. You walk forward, through carriage after carriage of people sitting very still. Your neighbors are in the fourth one. They do not look up.',
      'In first class there is one passenger left, with a crown and a mirror. The face in the mirror is yours.',
    ],
    after: [
      '"I got as far as you," she says. "I beat him. His coat was empty and his cap was on the floor, and the train was still moving, and somebody had to drive."',
      '"It took me a hundred years to put that cap down. Someone else picked it up. Someone always does." She punches your ticket and unlocks the door behind her.',
    ],
  },
];

export const STOPS = [
  ...KEEPERS.map(({ key, place, odds, recipe, text, arrive, after }) => {
    const def = forgeBoss({ ...recipe, cruelty: 'hard' }, `story-${key}`);
    return { place, arrive, after, recipe, boss: { ...def, winRate: odds, text: { ...def.text, ...text } } };
  }),
  {
    place: 'The end of the line', boss: CONDUCTOR,
    arrive: [
      'The last door opens onto a platform with no town behind it.',
      'He steps down, checks his watch and holds out a hand for your ticket. Six holes. "One more," says the Conductor.',
    ],
    after: [
      'The coat falls empty. The cap rolls to your feet and stops.',
      'Behind you the train is still running, with everyone you know aboard and nobody at the front. The cap looks about your size.',
    ],
  },
];
if (STOPS.length !== STORY_STOPS) throw new Error('STORY_STOPS in server/bossRecipe.js must match the number of stops');

export const ENDING_TEXT = {
  wear: {
    choice: 'Put on the cap', title: 'The New Conductor',
    text: [
      'It fits. You take the whole train home. You stop at every town on the way, and people walk out into the morning rubbing their eyes. Nobody sees who was driving.',
      'When the last of them is off, the doors close and the rails begin to hum. You check your watch. You do not remember owning a watch.',
    ],
  },
  leave: {
    choice: 'Leave it on the platform', title: 'The Long Walk',
    text: [
      'You walk to the front and pull the brake until something breaks. The train stops for good, somewhere deep in Kimeria, a long way from anywhere you know.',
      'The doors open. Your neighbors climb down and stare at all the moons. It is a very long walk home, and everyone is coming. Far behind you, somebody picks up a cap.',
    ],
  },
};

export const NEW_RIDE = { cleared: 0, losses: 0, ending: null };

/** A character's ride after one finished fight. Winning an old stop again changes nothing. */
export function afterFight(ride, stop, won) {
  return won ? { ...ride, cleared: Math.max(ride.cleared, stop + 1) } : { ...ride, losses: ride.losses + 1 };
}
