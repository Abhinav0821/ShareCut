/**
 * Everyday words. Someone writing "with priya" in small letters gives a name away, and "with pizza" does not.
 * Without a list, both look the same.
 */
const WORDS = new Set(`a able about above accept access account across act actual add address admin advance advice after afternoon again against age ago agree
ahead aid air airport alarm all allow almost alone along already alright also although always am amount an and angry animal another answer any anybody anyhow anymore
anyone anything anyway anywhere apart apartment app apple apply approve april are area aren argue arm around arrange arrive art as ask asleep assignment assistant at ate attach attend
august aunt auntie auto autumn available average avoid awake aware away awesome baby back bad bag bake balance ball bank bar base basic basically bath battery be beach bear beat beautiful
beauty became because become bed been beer before beg begin behind being believe bell below belt beside besides best bet better between beyond big bike bill birth birthday
biryani bit bite black blank blood blow blue board boat body book boost boot border bored boring born boss both bother bottle bottom bought bowl box boy brain bread break breakfast breath
bring broke broken bro brother brought brown brush budget build building bunch burger bus business busy but butter button buy by bye cab cabin cafe cake call calm came camera camp campus can cancel
candle cannot cant car card care careful carry cart case cash cat catch category cause ceiling celebrate cell center central centre certain certificate chai chain chair challenge chance change channel chapter
character charge charger chart chat cheap cheat check cheese chicken chief child children chill chocolate choice choose church circle city claim clash class classic classmate clean clear clever click client climb clinic
close cloth clothes cloud club coach coat code coffee coke cold collect college color colour come comfort comment common company compare complain complete computer concern condition conference confident confirm confuse congrats connect
consider contact contain content context continue control cook cool copy corner correct cost could count country couple course court cousin cover crack crazy cream create credit cricket cross crowd cry cup curd curious
current curry custom customer cut cute cycle dad daddy daily dal damage dance danger dark data date daughter day dead deadline deal dear death december decide decision deep degree delay delete deliver delivery demo
dentist department deposit desk dessert detail develop device dice did die diet difference different difficult dinner direct dirty discount discuss dish distance do doc doctor document does dog dollar done dont door
double doubt down download draft drama draw dream dress drink drive driver drop dry due during duty each ear early earn earth ease east easy eat edge edit education effect effort egg eight either elective
electric elevator eleven else email emergency employee empty end energy engine english enjoy enough enter entire entrance entry equal error especially essay etc even evening event ever every everybody everyday everyone everything
everywhere exact exam example excel except excite excuse exercise expect expensive experience expert explain extend extra eye face fact factory faculty fail fair fake fall family fan fancy far farm fast fat father fault favor
favorite favour favourite fear february fee feed feedback feel feet fellow felt female festival few field fifteen fifth fifty fight figure file fill film final finally find fine finger finish fire firm first fish fit five fix flat
flight floor flower fly focus folk folks follow food foot football for force foreign forever forget forgot fork form formal forty forward found four free french fresh friday fridge friend fries from front fruit frustrate full fun
fund funny furniture further future gain gallery game gang garden gas gate gave gear general gentle genuine get gift girl give glad glass go goal god goes gold gone good google got government grade grand
grandma grandpa grass great green greet grocery ground group grow guard guess guest guide guitar gully guy gym habit had hair haircut half hall hand handle hang happen happy hard has hat hate have he head health hear heard
heart heat heavy held hell hello help her here hers herself hey hi hide high hill him himself hint hire his history hit hobby hold hole holiday home homework honest honey hope horrible hospital hostel hot hotel hour house
how however huge human hundred hungry hurry hurt husband i ice icecream idea ideal if ignore ill image imagine important in inbox inch include indeed indoor info information inside instead insurance interest internet intern interview into
introduce invite iron is island issue it item its itself jacket jam january jeans job join joke journey juice july jump june junior just keep kept ketchup key keyboard kick kid kill kind king kitchen knee knew knife knock know lab label
lack ladder lady lake lamp land language laptop large last late later laugh laundry law lawyer lay lazy lead leader learn least leather leave lecture left leg lemon lend length less lesson let letter level library license lie life lift light
like limit line link lip list listen literally little live load loan local location lock lol long look loose lose loss lost lot loud love lovely low luck lucky luggage lunch machine mad made madam magic mail main major make male
mall mam man manage manager mango many map march mark market marriage marry mask match mate material math matter may maybe me meal mean meat medical medicine medium meet member memory men mention menu mess message met metal method metro
mid middle might mile milk million mind mine minimum minor minus minute mirror miss mistake mix mobile model mom moment mommy monday money month mood moon more morning most mother mountain mouse mouth move movie much mud multiple mum mummy
muscle music must mutual my myself nah name nap narrow nature near nearby nearly neat necessary neck need neighbor neighbour neither nervous net network never new news next nice night nine no nobody noise none noodles noon nope nor normal
north nose not note notebook nothing notice november now number nurse nut object obvious occasion october odd of off offer office official officer often oh oil ok okay old on once one onion online only onto open operation opinion option or
orange order ordinary organize original other our ours ourselves out outside oven over overall own owner pack package page paid pain paint pair pan panic pant papa paper parcel pardon parent park part partner party pass passion passport past
pasta patient pay payment peace pen pencil people pepper per percent perfect perhaps period permission permit person personal pet petrol phone photo pick picnic picture piece pile pin pink pizza place plain plan plane planet plant plastic
plate play please plenty plug plus pm pocket point police policy polite pool poor popular portal position positive possible post pot potato pound power practical practice prefer prepare present presentation president press pretty previous price
print printer private prize pro probably problem process produce product prof professional professor profile profit program progress project promise proof proper protect proud provide public pull purple purpose push put quality quarter queen question
queue quick quiet quit quite quiz quote race radio rain raise ran random rate rather reach react read ready real reason receipt receive recent recipe recommend record recover red reduce refer refund refuse regard regret regular reject relate
relation relax release remain remember remind remote remove rent repair repeat reply report request require research reserve reset resident respect respond rest restaurant result resume return review reward rice rich rid ride right ring rise
risk river road rock role roll roof room roommate rough round route routine row rubbish rude rule run rush sad safe said salad salary sale salt same sandwich sat saturday sauce save saw say scale scan scare schedule school science score
scream screen screenshot script sea search season seat second secret section security see seem seen select self sell sem semester send senior sense sent separate september serious serve service session set settle seven several shade
shake shall shame shape share sharp she sheet shelf shift ship shirt shock shoe shoot shop short should shoulder shout show shower shut shy sick side sign signal silent silly silver similar simple since sing single sink sir sister sit site
situation six size skill skin skip sky sleep slide slight slip slot slow small smart smell smile smoke smooth snack snow so soap social society sock soft software solid solution solve some somebody someday somehow someone something sometimes
somewhere son song soon sorry sort sound soup source south space spare speak special speed spell spend spent spice split spoke spoon sport spot spread spring staff stage stair stamp stand standard star start state station stay steal step stick still
stock stomach stone stop store storm story straight strange street stress strict strong student study stuff stupid style subject submit success such sudden sugar suggest suit summer sun sunday super supply support suppose sure surface
surprise sweet swim switch system table tablet take talk tall tap task taste tax taxi tea teach teacher team tear tech tell temperature temple temporary ten term terrible test text than thank thanks that the theater theatre their them then there
these they thin thing think third thirsty thirty this those though thought thousand thread three through throw thursday ticket tie tight till time tiny tip tire tired title to toast today together toilet told tomorrow tone tongue tonight too took
tool tooth top topic total touch tour toward towel tower town toy track trade traffic train training transfer travel treat tree trek trick trip trouble truck true trust truth try tuesday turn tv twelve twenty twice two type ugly uncle under
understand uniform union unique unit university unless until up update upload upon upper upset upstairs urgent us use used useful user usual vacation valid value van various vegetable vehicle version very via video view village violet visit voice
wait wake walk wall wallet want war warm warn was wash waste watch water wave way we weak wear weather website wedding wednesday week weekend weight weird welcome well went were west wet what whatever wheel when whenever where wherever whether
which while white who whoever whole whom whose why wide wife wifi wild will win wind window wine winter wire wish with within without woke woman women won wonder wont wood word work worker world worry worse worst worth would wow wrap write wrong
wrote yard yay yeah year yellow yep yes yesterday yet yogurt you young your yours yourself yup zero zone
aaj aap abhi acha accha aise aur baad bas behen beta bhai bhaiya bhi bohot bol bolo chal chalo char dada dadi dekh dekho didi do dost ek gaya ghar haan hai han hain hoga hum kaam kab kaise kal kar karke karna karo karte kaun ke khana ki ko koi kuch kya
kyu log mai main maine mat matlab mera mere mujhe nahi nai nana nani nhi par paise pehle phir raha sab sabko sahi saath sir teri tera thik theek toh tum tu usko usse woh wala yaar yahan ye yeh
unko isko usko inko kisi kisko kisne usne isne unhone unhe bacche bache log logo sabne maa baap papaji chacha chachi mama mami nana masi bua dost doston pyaar paisa kaunsa kitna kitne kitni wahi yahi matlab bilkul accha thoda zyada jaldi baat bata batao pata chalega lena dena diya diye liya liye
amazon uber ola swiggy zomato netflix google gmail youtube instagram insta spotify paytm gpay flipkart blinkit zepto phonepe airtel jio amul maggi facebook twitter linkedin github chatgpt claude gemini myntra ikea dominos
meetup hangout reunion batch contractor plumber electrician carpenter tailor painter cleaner maid watchman guard mechanic
asap btw bday brb dm dude etc fam fyi gang guys idk imo info insta irl lmao lmk lunch msg msgs nvm omg pls plz ppl ppt pdf ping rn sup thx tho tmr tmrw tomo ty ur wanna gonna gotta whatsapp zoom`.split(/\s+/))

/** Also knows ordinary endings, such as "slides", "asked" or "studying". */
export function everyday(word: string): boolean {
  const w = word.toLowerCase().replace(/['’].*$/, '').replace(/[^\p{L}]/gu, '')
  if (w.length < 2 || WORDS.has(w)) return true
  const stems = [/s$/, /es$/, /d$/, /ed$/, /ing$/, /r$/, /er$/, /ers$/, /est$/, /ly$/, /ful$/, /ment$/, /ness$/, /y$/].flatMap((end) => (end.test(w) ? [w.replace(end, '')] : []))
  return stems.some((s) => s.length > 2 && (WORDS.has(s) || WORDS.has(s + 'e') || WORDS.has(s.replace(/i$/, 'y')) || (/(.)\1$/.test(s) && WORDS.has(s.slice(0, -1)))))
}
