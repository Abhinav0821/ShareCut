import { describe, expect, it } from 'vitest'
import { localStranger } from '../src/lib/stranger.ts'
import type { Draft } from '../shared/types.ts'

/**
 * Phrases that are not in the benchmark. The first list was written before the rules. The second and third were written
 * after them: on their first run 14 of 25 and, after a revision, 18 of 20 were found. The rules have been extended since.
 */
const TELLING = [
  'spare key is in the shoe rack', 'I left the keys with the guard', 'key is taped behind the meter box', 'chabi gamle ke neeche hai',
  'just hand it to the security guard', 'please drop the parcel at the reception', 'you can leave it with my neighbour', 'knock on the door across the hall',
  'we are right opposite the petrol pump', 'third lane after the mosque', 'it is the yellow house near the lake', 'mandir ke peeche wali gali',
  'flat is just behind the City Mall', 'turn left past the water tank', 'I drop the kids at school at 8', 'after my gym class as usual',
  'I am home alone till Sunday', 'we are out of town until Monday', 'nobody is at home in the mornings', 'back from Goa on the 5th',
  'my dialysis got moved', 'saw the dermatologist again', 'got my blood test reports', 'Lotus Fertility Centre',
  'Green Park', 'Salt Lake Sector 5', 'South Bopal', 'Indira Chowk', 'I take the 7:40 local every day', 'my shift ends at ten',
  'the back door is never locked', 'extra key inside the flower pot', 'give it to the uncle at the tea stall', 'we stay above the bakery',
  'my building is beside the metro', 'take the lane next to the bank', 'I walk the dog at 6 every morning', 'gone to my parents place this week',
  'flying out tomorrow for ten days', 'he gets home from work at 7', 'started my antidepressants', 'physio at 5 today',
  'got the biopsy results', 'Koregaon Park', 'East Fort', 'Lajpat Nagar',
  'the bus drops me at the corner near the park', 'our terrace faces the stadium', 'watchman has a duplicate key', 'I go to the same gym on MG Road',
  'tuition ends at 8 then I walk back', 'first floor, red door', 'my insulin finished', 'leave the packet outside my room',
  'we are on vacation until the 12th',
  'my extra set of keys is with the neighbour', 'you can put it by the shed', 'we live two floors above the salon', 'house facing the playground',
  'the gate has a broken lock', 'we fly to Dubai on Friday', 'parents are travelling this week', 'pilates every Tuesday evening',
  'coaching gets over by 9', 'I take the same route home', 'picked up my antibiotics', 'ultrasound came back fine',
  'Banjara Hills', 'West Mambalam', 'ghar mandir ke saamne hai', 'ask the caretaker for access',
  'she started chemo', 'nobody will be home on Sunday', 'drop it at the watchman cabin', 'we just moved near Lake Road',
]
const HARMLESS = [
  'keep the key points short', 'the key idea is simple', 'press any key to continue', 'I am behind on the assignment', 'after the exam we can talk',
  'before the deadline please', 'near the end of the movie', 'the next step is testing', 'can you hand it in tomorrow', 'leave it for now',
  'drop the course if you want', 'school was fun', 'the test went well', 'blood red colour', 'home page is broken',
  'back in a minute', 'nobody replied', 'Order Details', 'Bill Summary', 'New Chat', 'South Indian Thali', 'Item Total', 'Delivery Partner Fee', 'Payment Method',
  'the meeting is on Friday', 'sounds good to me', 'park the idea for later', 'the lake looked great', 'see you after lunch', 'what is the main road project about',
  'the key takeaway is clear', 'door to door marketing', 'I gave it to him', 'bank holiday tomorrow',
  'college fest was near perfect', 'the bridge course is optional', 'market research report', 'hospital management elective',
  'physiology exam', 'under the new rules', 'please drop me a message', 'leave a comment',
  'at the end of the day', 'turn it off before you leave', 'after the second lecture', 'he put it in the chat',
  'call me later', 'Final Report', 'Hill climbing algorithm', 'East side story',
  'the house after party was fun', 'same as before', 'great park', 'we parked near the end',
  'test on Monday',
  'key change in the plan', 'the park was closed', 'he is at the hotel bar menu page', 'same route as the algorithm',
  'the bank approved it', 'training data is ready', 'what is above the line', 'leave the door open for feedback',
  'I am facing an issue', 'shop is out of stock', 'put it in the report', 'the window is too small on mobile',
  'we fly through topics', 'give it to me', 'library function is slow', 'the building blocks of code',
  'left after the show',
]
const findings = (text: string) => localStranger({ audience: 'public', claim: 'what was said', items: [{ id: 'r0', row: 0, kind: 'text', text }] } as Draft)

describe('indirect clues', () => {
  it('are found in many wordings', () => {
    expect(TELLING.filter((t) => !findings(t).length)).toEqual([])
  })
  it('leaves ordinary lines alone', () => expect(HARMLESS.filter((t) => findings(t).length)).toEqual([]))
})
