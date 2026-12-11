// What the Isles' people say (AGENTS.md "The Isles"): small talk by region, what each does, what they make of who you
// are, the talks they have with each other, and answers to what you say to them (the talk panel's buttons, or typed:
// matched by keywords, no model behind it).

export type Place = 'home' | 'frost' | 'haven' | 'lake'
export const PLACE_NAME: Record<Place, string> = { home: 'the village', frost: 'Frostpeak', haven: 'Haven', lake: 'Mirrormere' }
export type Topic = 'hello' | 'who' | 'job' | 'around' | 'news' | 'bye'
export type Asker = { name: string; job?: string; place: Place; you: string; night: boolean }
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]

export const CHAT: Record<Place, string[]> = {
  home: [
    "Mind the edge. Nobody's ever found the bottom.",
    'Take the boat out on the lake. The koi come right up to it.',
    'The clouds are pink all evening here. Every evening.',
    'Stay till dark: everyone goes down to the fire.',
    'There is a tree on an isle to the north-east, all in blossom. Fly there.',
    'The observatory is out west, high up. Look through the telescope.',
    'Fish bite best off the end of the jetty. Ask Wren.',
    "When it rains, look east afterwards. There's always a rainbow.",
    "Been to Frostpeak? Snow on the ground and a hot spring. Open your map, it's a blink away.",
    'An airship came over this morning, on its way to Haven.',
  ],
  frost: [
    'Cold enough for you? The spring will fix that.',
    'Nils has skated that pond every day since it froze. Forty years.',
    'The path up the mountain is steep. The view from the cairn is worth it.',
    "Gunnar's chopping again. Every fire on Frostpeak is his wood.",
    'Mind the ice by the edge. It creaks.',
    "Hilde's soup is the best thing on any isle. Don't tell Haven.",
    'Somebody rings the bell on the high isle at midwinter. Nobody knows who.',
  ],
  haven: [
    "Welcome to Haven! Biggest town on the isles. Don't get lost.",
    "The clock's three minutes slow. It has been since before I was born.",
    'The airships come in at the docks, east. Go and watch them.',
    'Fresh bread on the plaza, if you get there before noon.',
    'The fountain never freezes. Frostpeak folk come down just to look at it.',
    "Garrick guards the clock tower. From what, he won't say.",
    "Isolde runs the docks. If you want passage, she's the one to ask.",
  ],
  lake: [
    'Welcome to Mirrormere! Mind the planks, they bounce.',
    'Step in the spout, out past the boats to the east. It throws you right up onto the little isle. Then jump!',
    "The water falls out of the sky here. Out of the isles, out of the Halo. All day, all night. Nobody's found where it comes from.",
    'See the ring over the west islet? The Halo. Nothing holds it up. Swim in under it, if you dare. The stone in the middle hums.',
    'Climb the columns out east of the hub. Round and round, all the way up. Best view on the lake.',
    'Swim if you like. The water is warm, and the fish are friendly.',
    'The market barge is north of the hub. Fresh fish, if you like fish.',
    'Look down from the boardwalk after dark. The bottom of the lake lights up. Something down there is still running.',
    'The lake spills off the south-west edge. Do not swim that way.',
    'Dive off the board at the end of the west walk. Or the high one, if you are brave.',
  ],
}
export const NIGHT: Record<Place, string[]> = {
  home: ['Sit by the fire a while.', 'Make a wish on a lantern, and let it go.', "The aurora's out. A good sign.", "Pell's playing the old tunes tonight."],
  frost: ['Warm your hands. The night up here bites.', 'Look up: the stars are closer from Frostpeak.', 'The spring steams all night. Lovely in the dark.'],
  haven: ['The fountain glows at night. Nobody knows why.', 'Lute plays here every night. Same three songs.', 'The airship lamps look like stars, coming in.'],
  lake: ['Look at the lights under the water. The whole floor of the lake is a machine. Nobody knows what it does.', 'Come and sit by the fire on the hub. Lark plays late.', 'The falls never stop, even at night. Listen.'],
}
export const HELLO = ['Evening!', 'Hello there.', 'Lovely light.', 'Oh, hi!', 'Hey!']
// what they say to your spells (spells.ts): thrown, floated, and coming down again
export const FLUNG = ['Whoa!', 'Not again!', 'My hat!', 'Aaaaah!', 'Was that you?!', 'Put me down!', 'Wizards!', 'Hold on to something!']
export const FLOATING = ["I'm floating!", 'Get me down!', 'Oh, the view…', 'Wheee!', 'My feet!', "This wasn't on today's list."]
export const LANDED = ['Ow.', "I'm okay!", 'Again! Again!', 'Was that necessary?', 'I can see my house from— oh.', "I'm telling the elder.", 'Best day ever.', 'My knees…']
export const ABOUT: Record<string, string[]> = {
  ranger: ['A ranger! Come far?', 'Keep your hood up. The rain comes sideways up here.'],
  huntress: ['Nothing to hunt up here but koi, and we let those go.', 'You walk like a hunter. Quiet.'],
  peasant: ["New on the isles? You've the hands of someone who works a field.", 'Bram could use help at the mill, if you are idle.'],
  maid: ['Is that you, Rhoswen? Oh. Sorry, the light.', 'Your hair! The wind up here ruins mine.'],
  farmer: ['Lavender or barley, friend?', 'The soil up here is the best I ever had. Mind the edge when you plough.'],
  baker: ['Did Odile send you? She is always short of flour.', 'You smell of fresh bread. Lucky.'],
  elder: ['Evening, grandfather. Sit by the fire tonight.', "Ansel's got a beard like yours. Brothers?"],
  lass: ['Are you new? I know everyone here.', 'Race you to the bridge!'],
}

// who they are, and what they do (by name); the rest by where they live
const BIO: Record<string, [string, string[]]> = {
  Wren: ["I'm Wren. I fish off the jetty and put back everything I catch.", ['Quiet, you will scare them. Stand at the end and press Q to cast.', 'Caught a gold one this morning. Let it go.']],
  Bram: ['Bram, the miller.', ['Lavender flour. Makes the bread blue.', 'The sails turn even when there is no wind. Do not ask me how.']],
  Ansel: ['Ansel, keeper of the light. Forty years now.', ['The stair has sixty steps. I counted.', 'The lamp has not gone out in a hundred years.']],
  Odile: ['Odile. Bread and honey, at the market.', ['Fresh bread, pears, pots of honey!', 'The well water is the sweetest on any isle.']],
  Pell: ['Pell. I play. Badly, but loudly.', ['I play at the fire every night. Come and listen.', 'Requests? I know three tunes. All of them are this one.']],
  Hilde: ['Hilde. I keep the lodge, and the fire.', ['Come and warm your hands. Soup later.', 'The fire has not gone out all winter. All winter is always, here.']],
  Osric: ['Osric. Retired. Professionally warm.', ['I soak. Every day, after the walk down.', 'Best seat on Frostpeak, this. Hop in.']],
  Liesl: ["Liesl! I'm only in the spring because my feet froze skating.", ['Nils taught me to skate. Then he taught me to fall.', 'Wade in, the water is perfect.']],
  Nils: ['Nils. I skate.', ['Round and round. Forty years of round.', 'Want to try? Just walk on. Mind your knees.']],
  Kari: ['Kari. I race Nils on the ice. I always lose.', ['Faster on the corners, slower on the straights. That is the secret.', 'The ice is thickest in the middle.']],
  Gunnar: ['Gunnar. Woodcutter.', ['Every log on every fire on Frostpeak is mine.', 'Pine burns hot and fast. Like my temper.']],
  Aldric: ['Aldric. I watch the weather from the ledge.', ['It will snow. It always snows. I am always right.', 'From up here you can see Haven on a clear day. Just.']],
  Mabel: ['Mabel. Bread, on the plaza.', ['Rye, oat, lavender loaf from the village. Take your pick.', 'Up before the sun, every day. Ask me why. I do.']],
  Tobias: ['Tobias. Fruit and veg.', ['Pears from the village, apples from the Grove.', 'Two for one on anything that has rolled under the stall.']],
  Signe: ['Signe. I weave the cloth for the airship envelopes.', ['That striped one at the dock? Mine.', 'Silk from the Grove, dye from the lavender.']],
  Lute: ['Lute. I play by the fountain.', ['Coins in the hat, if you liked it. Or if you did not, so I stop.', 'The fountain keeps time better than the clock.']],
  Garrick: ['Garrick. I guard the clock tower.', ['Nobody goes up the tower. Orders.', 'What is up there? The bell. And the orders.']],
  Isolde: ['Isolde, harbour master.', ['Two ships in, one going round. A slow day.', 'The airship round the isles never stops. The crew sleep in shifts.']],
  Bo: ['Bo. I carry things.', ['Crates to the pier, crates from the pier.', 'Want to help? No? Nobody does.']],
  Jory: ['Jory. I carry the things Bo drops.', ['Bo dropped a crate of eggs once. Once.', 'The ships bring silk and take bread.']],
  Ada: ['Ada. I sweep the plaza.', ['Somebody has to. Every leaf on the isles ends up here.', 'Mind the wet stones by the fountain.']],
  Quill: ['Quill. I read.', ['This one is about a sky with nothing under it. Imagine.', 'There is a library in the clock tower. Garrick will not let me in.']],
  Hamish: ['Hamish. I run the tavern, when Petra lets me.', ['Pies at the tavern. Hot.', 'Petra and I have been arguing about the clock for ten years.']],
  Petra: ['Petra. I run the tavern. Hamish helps.', ['He says I argue. I discuss.', 'Try the cider. It is from the Grove.']],
  Maud: ["Maud. These are my sheep. Don't count them, they hate it.", ['Round and round the paddock. They follow me, I follow them.', 'The black one is Soot. He thinks he is a dog.']],
  Hob: ['Hob. Farmhand.', ['Barn to paddock, paddock to barn.', "Maud says the sheep like me. They don't."]],
  Zara: ['Zara. I travel. Isle to isle, song to song.', ['We stop wherever the wagon stops.', 'Sit by the fire. I take requests, I just never play them.']],
  Tam: ['Tam. I keep the camp’s maps.', ['There are isles past the cloud banks nobody has drawn. Yet.', 'I am reading about Frostpeak. I hear the soup is good.']],
  Oona: ['Oona. I mend things. Pots, wheels, hearts.', ['The wagon wheel broke again. Third time this month.', 'Bring me anything broken. Not the koi.']],
  Rowan: ['Rowan. Forty years in this orchard.', ['Apples, pears, a plum tree that will not grow plums.', 'Tobias sells our fruit in Haven. Tell him the pears are sweet this year.']],
  Fern: ['Fern. I pick, Rowan points.', ['Mind the hives. The bees are friendly. Mostly.', 'Cider is just apples that waited.']],
  Alder: ['Alder. I guard Highkeep.', ['Nobody has attacked the keep in three hundred years. I am very good.', 'Climb the tower if you can fly. Best view of Frostpeak.']],
  Wilmot: ['Wilmot, steward of the keep.', ['I keep the records. Mostly of who borrowed what.', 'The banner is new. The wind has opinions about it.']],
  Kestrel: ['Kestrel. Wall patrol.', ['Eight laps of the wall a watch. I could do it asleep. I have.', 'Seen anything odd out there? Report it to Alder. Or me.']],
  Nerys: ['Nerys. I fish off my bow, and sell what I catch on the barge.', ['Blue ones, gold ones, and a silver one as long as your arm. That one I let go.', 'Born on this boat. Never slept on land. It does not move enough.']],
  Pike: ['Pike. I keep the boats afloat. Mostly mine.', ['Every boat here leaks. The trick is to leak slower than you bail.', 'Need a hull patched? Bring me a plank and a story.']],
  Coral: ['Coral. I read on the deck. Do not splash.', ['This one is about a sea with no bottom. Imagine.', 'The best light for reading is the light off the water.']],
  Tarn: ['Tarn. Fisherman. Fisher. Whatever. I catch fish.', ['The big fish keep to the deep water, out by the falls.', 'Patience. And a good hat.']],
  Isla: ['Isla. I build the boats, Reed tells me how.', ['This one will float. Probably. Reed says so.', 'The wood comes up from the Grove on the airship.']],
  Reed: ['Reed. I have lived on the water eighty years.', ['When I was a boy, there was one boat. Mine. Now look.', 'The falls were here before the boats. Before anyone.']],
  Marlow: ['Marlow. I fish, and I tell people about the time I caught the big one.', ['It was this long. No, longer.', 'Out on the west walk is the best spot. Do not tell Tarn.']],
  Brine: ['Brine. Fish, on the barge.', ['Fresh this morning! Well. This afternoon.', 'The blue ones taste of nothing. The gold ones taste of gold.']],
  Wynn: ['Wynn. Fruit and greens, grown on the boats.', ['Every roof here is a garden. Look up.', 'Tomatoes love the damp. So does the moss.']],
  Olwen: ['Olwen. Lanterns, rope, and anything that floats.', ['The lights afloat round the hub? Mine. Old glass, and a glow I fish up from the deep.', 'Rope! Rope for everything. You never have enough rope.']],
  Lark: ['Lark. I play on the barge by day and by the fire at night.', ['Water carries music. You can hear me from the far shore.', 'My song about the falls has three verses. Every verse is about falling.']],
  Sedge: ['Sedge. I keep the fire on the hub.', ['The pavilion is older than the boats. Older than the village, maybe.', 'Come back after dark. Everyone does.']],
  Minnow: ['Minnow! I can swim faster than Pebble.', ['Race you round the boat!', 'Have you been up the spout? You fly!']],
  Pebble: ['Pebble. Minnow cheats.', ['She pushes off the boats. That is cheating.', 'I swam down to the lights once. They hum. Like a cat.']],
  Willa: ['Willa. I swim lengths. Every morning, every evening.', ['One hundred lengths. Or until the fish get bored of me.', 'The water is warmest under the falls. Strange, but true.']],
  Ferris: ['Ferris. I sweep the boardwalk.', ['Everything ends up on the boardwalk. Fish, mostly.', 'Mind the gap by the barge. People fall in. Daily.']],
  Dorran: ['Dorran. I taught half the watch in Haven to hold a sword, before I came home. Now I teach you.', ['Fists first, then the blade. Watch their shoulders: a white flash, you turn it on them.', 'Never fight three at once if you can take one quietly first.', 'Orange is a blow you cannot turn. Jump back from it.']],
  Garth: ['Garth, warden of the village. Somebody has to mind the shrine now there is something on it.', ['They come at dusk, over the bridges. We will be ready.', 'Tilda is quicker. I am louder. It works.']],
  Tilda: ['Tilda. Warden. Garth and I keep the shrine.', ['Watch the bridges when the light goes. That is when they come.', 'Garth talks to the shrine when he thinks nobody is listening.']],
  Ione: ['Ione. I keep the lanterns at the old temple.', ['Walk through the gate. It takes you somewhere. Never the same place twice.', 'Nobody knows who built it. I like it that way.', 'The light over the gate has not gone out since before the village.']],
}
const DOES: Record<Place, string[]> = {
  home: ['Me? I walk the paths. Somebody has to keep them worn.', 'Bit of everything. Mill, market, fire.', 'I help Odile at the market, mornings.'],
  frost: ['I carry wood for Gunnar, when my back allows.', 'I climb to the cairn every morning. Good for the legs.', 'I mend coats. Lots of coats, up here.'],
  haven: ['I work the docks, some days. The market others.', 'I clean the airship windows. Lot of windows.', 'Errands. Haven is all errands.'],
  lake: ['I tie boats up and untie them. Busy, busy.', 'I paint the boats. Every year a new colour.', 'I catch what falls off the barge. You would be amazed.'],
}
const NEWS: Record<Place, string[]> = {
  home: ['Wren swears there is a koi in the lake as long as the boat.', 'Pell has written a new tune. It sounds like the old one.', 'Somebody saw lights on the Observatory isle last night.'],
  frost: ['Gunnar found a pine with a nest of firefinches in it. He would not cut it.', 'Nils fell on the ice. First time in ten years. He says it was on purpose.', 'They say the bell rang by itself last night.'],
  haven: ['The clock stopped for an hour yesterday. Garrick says it was resting.', 'Hamish and Petra are arguing again. About the clock. Again.', 'A new airship is being built. Signe is weaving it a red coat.'],
  lake: ['Minnow went up the spout three times yesterday. Her mother does not know.', 'Pike says the big falls is getting louder. Reed says it always was.', 'The lights under the water ran twice as fast last night. Then stopped. Then started again.'],
}
const AROUND: Record<Place, string[]> = {
  home: ['The market is over the east bridge. The mill to the north-west, the lighthouse south. Fly out to the Grove and the Observatory.', 'Take the boat on the lake, fish at the jetty, climb the lighthouse. At night, the fire.'],
  frost: ['The hot spring is just south of the square. The frozen pond east. The path up the mountain takes you to the summit cairn.', 'Cross the bridge to Gunnar, east. Fly up to the bell on the high isle.'],
  haven: ['The plaza and the fountain, the clock tower north of it, the docks east across the bridge. The tavern is by the ring road.', 'Watch the airships come in at the docks. Then pie at the tavern.'],
  lake: ['The boardwalks go out from the hub, the pavilion with the green dome. The market barge is north of it. The spout is east, past the boats: step in.', 'Swim, dive off the board at the end of the west walk, ride the spout up to the little isle and jump off the high board. Then sit by the fire.'],
}
const WEATHER: Record<Place, string> = {
  home: 'Pink clouds every evening. Rain sometimes, then a rainbow.',
  frost: 'Cold, clear, and colder at the top. The spring keeps us warm.',
  haven: 'Always a breeze off the clouds. Good for airships.',
  lake: 'Mist off the falls, mostly. Rainbows in it when the sun is low.',
}
const PLACES: [RegExp, string][] = [
  [/hot ?spring|bath|soak/, 'The hot spring is at Frostpeak, just below the lodge square. Wade in, nobody minds.'],
  [/\bice\b|skat|frozen/, "The frozen pond's at Frostpeak, east of the square. Nils will race you."],
  [/summit|cairn|climb|mountain|peak\b/, 'The path up the mountain starts behind the lodges at Frostpeak. The cairn is at the top. Take a coat.'],
  [/frost|snow/, "Frostpeak is far to the north-west: snow, pines, a hot spring. Open your map with M and you're there."],
  [/haven|town|city|harbou?r|port/, 'Haven is the big town, far to the south-east. A clock tower, a market, airships at the docks. M for the map.'],
  [/airship|\bship|dock|pier/, "Airships tie up at Haven's docks. One goes round all the isles, all day. Look up."],
  [/clock/, "Haven's clock tower. Never been right once."],
  [/tavern|pie|cider|food|eat|hungry|drink/, "Hamish and Petra's tavern, in Haven. Or Hilde's soup at Frostpeak. Or Odile's bread."],
  [/market|stall|buy|shop|bread/, "There's a market over the village's east bridge, and three stalls on Haven's plaza."],
  [/mill|lavender/, "The mill's over the village's north-west bridge, in the lavender. Bram's there."],
  [/lighthouse|lamp/, 'The lighthouse is on the isle south of the village. Sixty steps up to the gallery.'],
  [/grove|blossom|swing/, "The Grove is out north-east of the village: a great tree in blossom, with a swing. You'll have to fly: F."],
  [/observ|telescope/, 'The Observatory is out south-west, high up. Look through the telescope with E.'],
  [/lake|fish|koi|boat|jetty/, "The lake is by the village. Take the boat out with E, or fish off the jetty's end with Q."],
  [/fire|dance|music|band|fiddl|song/, 'Come dark, everyone gathers: the fire in the village and at Frostpeak, the fountain in Haven. There is music.'],
  [/bell/, "The bell hangs on the little isle above Frostpeak. You'd have to fly up."],
  [/sheep|farm|shepherd|maud/, "Shepherd's Rest is the isle east of the village. Maud and her flock. Fly over: F."],
  [/keep|castle|tower|knight|guard/, 'Highkeep is the big isle west, towards Frostpeak: a tower, a wall, banners. Alder keeps the gate.'],
  [/camp|travell|wagon|tent/, "The travellers' camp is south-east, on its own isle. Zara plays there every night."],
  [/orchard|apple|pear|fruit|bee|hive/, 'The orchard is the little isle south-west of the village. Rowan and Fern pick all day.'],
  [/spout|geyser|fountain in the|jump|high board|dive|diving/, "Out east of the boats at Mirrormere there's a spout: step in and it throws you up onto the little isle over the lake. There's a board up there to dive back in from."],
  [/halo|ring|monolith|engine|machine|column|basalt|crater|neon/, "At Mirrormere, out south-west. The whole isle's a crater of black glass, the lake's floor a machine that still lights up, and a ring hangs over it pouring water. M for the map."],
  [/mirror|mere|houseboat|boat folk|lagoon|swim|waterfall|falls/, 'Mirrormere is out south-west: a whole isle of lake, houseboats on it, falls pouring into it from the isles above. M for the map.'],
  [/temple|ruin|hermit|gate|portal/, "The old temple is the high isle north-east, with the beam of light. Walk through its gate and it takes you somewhere else on the isles. Ione keeps it."],
]
const JOKES = [
  "Why don't the isles fall? They've never looked down.",
  'What do the koi call the jetty? The ceiling.',
  "I asked the clock tower the time. It's still thinking.",
  "How does a snowman get around? Icicle. I didn't say it was good.",
  "Why did the airship break up with the cloud? Too much hanging around.",
]
const FALLBACK = ["Hm? Say that again, slower.", "Couldn't tell you. Ask me what there is to see.", 'Ha! If you say so.', "That's a question for the elders. Or the koi."]
const HOW = ['Well enough, thank you!', 'Busy. Always busy.', 'Better for the company.', 'Never better. Never worse, either.']

/** One answer: to a topic (a button), or to what you typed. `bye` ends the talk. */
export function answer(a: Asker, q: Topic | string): { line: string; bye?: boolean } {
  const t = q.toLowerCase(), bio = BIO[a.name]
  const is = (re: RegExp) => re.test(t)
  if (q === 'bye' || is(/\b(bye|goodbye|farewell|see (you|ya)|later|leave)\b/)) return { line: pick(['Safe travels!', 'Mind the edge!', 'Come back soon.', 'Off you go, then.']), bye: true }
  if (q === 'hello') return { line: `${pick(HELLO)} ${a.night ? pick(NIGHT[a.place]) : pick(CHAT[a.place])}` }
  if (is(/\b(thanks?|thank you|cheers|ty|thx)\b/)) return { line: pick(['Any time.', 'No trouble at all.', 'Glad to help.']) }
  if (is(/how (are|r) (you|u)|how's it going|how do you do|you (ok|alright|well)/)) return { line: pick(HOW) }
  if (q === 'who' || is(/who are you|your name|\bname\b|who r u/)) return { line: bio ? bio[0] : `${a.name}. I live here, at ${PLACE_NAME[a.place]}.` }
  if (q === 'job' || is(/\b(job|work|do you do|doing|busy)\b/)) return { line: bio ? pick(bio[1]) : pick(DOES[a.place]) }
  if (q === 'news' || is(/\b(news|gossip|happen|rumou?r|stor(y|ies)|heard)/)) return { line: pick(NEWS[a.place]) }
  if (q === 'around') return { line: pick(AROUND[a.place]) }
  for (const [re, line] of PLACES) if (is(re)) return { line }
  if (is(/\b(weather|rain|sun|sky|wind|cloud|cold|warm)/)) return { line: WEATHER[a.place] }
  if (is(/\b(night|dark|aurora|lantern|moon|stars?)\b/)) return { line: pick(NIGHT[a.place]) }
  if (is(/\b(joke|funny|laugh)/)) return { line: pick(JOKES) }
  if (is(/\b(help|how do i|controls?|keys?)\b/)) return { line: 'WASD to walk, F to fly, M for the map and travel. E to talk to anyone.' }
  if (is(/\b(where|explore|visit|see|around|interesting|fun|places?|go)\b/)) return { line: pick(AROUND[a.place]) }
  if (is(/\b(me|myself|i am|i'm|my)\b/)) return { line: pick(ABOUT[a.you] ?? FALLBACK) }
  if (is(/\b(hi|hello|hey|hiya|evening|morning|greetings|yo)\b/)) return { line: pick(HELLO) }
  if (is(/^(yes|yeah|yep|sure|ok|okay)\b/)) return { line: 'Good, good.' }
  if (is(/^(no|nope|nah)\b/)) return { line: 'Fair enough.' }
  return { line: pick(FALLBACK) }
}

// talks between them: lines turn about, first speaker first. By region; the pairs who keep a place have their own.
export const TALKS: Record<Place, string[][]> = {
  home: [
    ['Did you see the koi this morning?', 'The gold one? It looked at me.', 'They do that.'],
    ['Going to the fire tonight?', 'Wouldn\'t miss it.', 'Pell has a new tune.', 'Oh no.'],
    ['Rain later, Bram says.', 'Bram always says that.', 'He was right yesterday.'],
    ['Have you been to Haven?', 'Once. Too many people. Lovely bread.'],
    ['The lighthouse lamp flickered last night.', 'Ansel says it winked.'],
  ],
  frost: [
    ['Cold today.', 'Cold every day.', 'Colder, then.'],
    ['Off to the spring?', 'After I have climbed to the cairn.', 'Show-off.'],
    ['Gunnar cut down the big pine.', 'He did not! The one with the nest?', 'No. The other big pine.'],
    ['Did you hear the bell last night?', 'I heard it. Nobody was up there.', 'Brr.'],
    ['Soup at Hilde\'s?', 'Always.'],
  ],
  haven: [
    ['Ship\'s late.', 'Ships are always late.', 'This one is later.'],
    ['What time is it?', 'Clock says four.', 'So it\'s quarter past.'],
    ['Mabel\'s out of rye.', 'Again? I\'ll go to Tobias.', 'He\'s out of pears.'],
    ['Seen the new envelope Signe\'s weaving?', 'Red. Very red.', 'You\'ll see it from Frostpeak.'],
    ['Pie at the tavern?', 'If Hamish and Petra have stopped arguing.', 'They never stop.'],
  ],
  lake: [
    ['Your boat is listing.', 'It is not listing. It is leaning. On purpose.'],
    ['Going up the spout?', 'At my age?', 'Minnow does it.', 'Minnow is nine.'],
    ['Fish are jumping by the falls.', 'They always jump by the falls.', 'Higher today.'],
    ['Fire tonight?', 'Fire every night.', 'Then yes.'],
    ['Did you hear the big fall in the night?', 'You can always hear the big fall.', 'Louder, though.'],
  ],
}
export const PAIRS: Record<string, string[][]> = {
  Osric: [
    ['Warmer today.', 'You say that every day.', 'It is warmer every day.'],
    ['Did Nils fall again?', 'Twice. He says the ice moved.'],
  ],
  Isla: [
    ['Hand me the hammer.', 'Which hammer?', 'The one in your hand, Reed.'],
    ['Will this one float?', 'Everything floats once.'],
  ],
  Hamish: [
    ['The clock is slow.', 'The clock is fast.', 'It is slow, Petra.', 'Fast.'],
    ['We need more cider.', 'You drank the cider.', 'I tested the cider.'],
    ['Busy night ahead.', 'Every night is busy when you never do the dishes.'],
  ],
}
