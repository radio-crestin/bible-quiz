/** The closed lists the questions are tagged from: key | Romanian | English. Quizzes on people, events and topics come from these. */
const read = (s: string) => new Map(s.trim().split("\n").map((l) => { const [k, ro, en] = l.split("|").map((x) => x.trim()); return [k!, { ro: ro!, en: en! }]; }));
export const PEOPLE = read(`
adam|Adam|Adam
eve|Eva|Eve
cain-abel|Cain și Abel|Cain and Abel
noah|Noe|Noah
abraham|Avraam|Abraham
sarah|Sara|Sarah
lot|Lot|Lot
isaac|Isaac|Isaac
rebekah|Rebeca|Rebekah
jacob|Iacov, patriarhul|Jacob the patriarch
esau|Esau|Esau
laban|Laban|Laban
leah-rachel|Lea și Rahela|Leah and Rachel
joseph|Iosif, fiul lui Iacov|Joseph, son of Jacob
judah|Iuda, fiul lui Iacov|Judah, son of Jacob
moses|Moise|Moses
aaron|Aaron|Aaron
miriam|Maria, sora lui Moise|Miriam
pharaoh|Faraon|Pharaoh
balaam|Balaam|Balaam
caleb|Caleb|Caleb
joshua|Iosua|Joshua
rahab|Rahav|Rahab
deborah-barak|Debora și Barac|Deborah and Barak
gideon|Ghedeon|Gideon
abimelech|Abimelec, fiul lui Ghedeon|Abimelech, son of Gideon
jephthah|Iefta|Jephthah
samson|Samson|Samson
ruth|Rut|Ruth
boaz|Boaz|Boaz
naomi|Naomi|Naomi
hannah|Ana, mama lui Samuel|Hannah
eli|Eli|Eli
samuel|Samuel|Samuel
saul|Împăratul Saul|King Saul
jonathan|Ionatan|Jonathan
david|David|David
goliath|Goliat|Goliath
abigail|Abigail|Abigail
bathsheba|Bat-Șeba|Bathsheba
joab|Ioab|Joab
absalom|Absalom|Absalom
mephibosheth|Mefiboșet|Mephibosheth
nathan|Natan|Nathan
solomon|Solomon|Solomon
queen-of-sheba|Împărăteasa din Seba|The Queen of Sheba
rehoboam|Roboam|Rehoboam
jeroboam|Ieroboam|Jeroboam
elijah|Ilie|Elijah
elisha|Elisei|Elisha
ahab|Ahab|Ahab
jezebel|Izabela|Jezebel
naaman|Naaman|Naaman
jehu|Iehu|Jehu
jehoshaphat|Iosafat|Jehoshaphat
joash|Ioas|Joash
uzziah|Ozia|Uzziah
hezekiah|Ezechia|Hezekiah
manasseh|Manase, împăratul|King Manasseh
josiah|Iosia|Josiah
ezra|Ezra|Ezra
nehemiah|Neemia|Nehemiah
esther|Estera|Esther
mordecai|Mardoheu|Mordecai
haman|Haman|Haman
job|Iov|Job
isaiah|Isaia|Isaiah
jeremiah|Ieremia|Jeremiah
ezekiel|Ezechiel|Ezekiel
daniel|Daniel|Daniel
daniels-friends|Șadrac, Meșac și Abed-Nego|Shadrach, Meshach and Abednego
nebuchadnezzar|Nebucadnețar|Nebuchadnezzar
hosea|Osea|Hosea
amos|Amos|Amos
jonah|Iona|Jonah
zerubbabel|Zorobabel|Zerubbabel
jesus|Isus|Jesus
mary|Maria, mama lui Isus|Mary, mother of Jesus
joseph-of-nazareth|Iosif din Nazaret|Joseph of Nazareth
john-baptist|Ioan Botezătorul|John the Baptist
zechariah-elizabeth|Zaharia și Elisabeta|Zechariah and Elizabeth
herod|Irozii|The Herods
peter|Petru|Peter
andrew|Andrei|Andrew
john|Apostolul Ioan|John the apostle
james|Iacov, fratele lui Ioan|James, brother of John
philip|Filip|Philip
matthew|Matei|Matthew
thomas|Toma|Thomas
judas|Iuda Iscarioteanul|Judas Iscariot
nicodemus|Nicodim|Nicodemus
zacchaeus|Zacheu|Zacchaeus
lazarus|Lazăr|Lazarus
martha-mary|Marta și Maria|Martha and Mary
mary-magdalene|Maria Magdalena|Mary Magdalene
pilate|Pilat|Pilate
stephen|Ștefan|Stephen
paul|Pavel|Paul
barnabas|Barnaba|Barnabas
silas|Sila|Silas
timothy|Timotei|Timothy
titus|Tit|Titus
cornelius|Corneliu|Cornelius
lydia|Lidia|Lydia
aquila-priscilla|Acuila și Priscila|Aquila and Priscilla
apollos|Apolo|Apollos
felix-festus-agrippa|Felix, Festus și Agripa|Felix, Festus and Agrippa
onesimus-philemon|Onisim și Filimon|Onesimus and Philemon
melchizedek|Melhisedec|Melchizedek
`);
export const EVENTS = read(`
creation|Creația|Creation
fall|Căderea în păcat|The fall
flood|Potopul|The flood
babel|Turnul Babel|The tower of Babel
sodom|Sodoma și Gomora|Sodom and Gomorrah
offering-of-isaac|Jertfirea lui Isaac|The offering of Isaac
joseph-in-egypt|Iosif în Egipt|Joseph in Egypt
plagues|Urgiile Egiptului|The plagues of Egypt
passover|Paștele|The Passover
exodus|Ieșirea din Egipt|The exodus
sinai|Legea dată pe Sinai|The law at Sinai
golden-calf|Vițelul de aur|The golden calf
wilderness|Drumul prin pustie|The journey through the wilderness
twelve-spies|Iscoadele trimise în Canaan|The spies in Canaan
jordan-crossing|Trecerea Iordanului|Crossing the Jordan
jericho|Cucerirea Ierihonului|The fall of Jericho
conquest|Cucerirea și împărțirea Canaanului|Taking and dividing Canaan
david-flight|David fugar din calea lui Saul|David on the run from Saul
absalom-revolt|Răscoala lui Absalom|Absalom’s revolt
temple-building|Zidirea Templului|Building the temple
kingdom-divided|Împărțirea împărăției|The kingdom divided
carmel|Ilie pe muntele Carmel|Elijah on Mount Carmel
fall-of-jerusalem|Căderea Ierusalimului și robia|The fall of Jerusalem and the exile
fiery-furnace|Cuptorul aprins|The fiery furnace
lions-den|Groapa cu lei|The lions’ den
return-from-exile|Întoarcerea din robie|The return from exile
walls-rebuilt|Rezidirea zidurilor Ierusalimului|Rebuilding the walls of Jerusalem
nativity|Nașterea lui Isus|The birth of Jesus
baptism-of-jesus|Botezul lui Isus|The baptism of Jesus
temptation|Ispitirea lui Isus|The temptation of Jesus
calling-disciples|Chemarea ucenicilor|The calling of the disciples
sermon-on-mount|Predica de pe munte|The Sermon on the Mount
feeding-crowds|Înmulțirea pâinilor|Feeding the crowds
transfiguration|Schimbarea la față|The transfiguration
triumphal-entry|Intrarea în Ierusalim|The entry into Jerusalem
last-supper|Cina cea de taină|The Last Supper
gethsemane|Ghetsimani și prinderea lui Isus|Gethsemane and the arrest of Jesus
trial-of-jesus|Judecarea lui Isus|The trial of Jesus
crucifixion|Răstignirea|The crucifixion
resurrection|Învierea lui Isus|The resurrection of Jesus
ascension|Înălțarea la cer|The ascension
pentecost|Rusaliile|Pentecost
early-church|Biserica din Ierusalim|The church in Jerusalem
pauls-conversion|Convertirea lui Pavel|Paul’s conversion
pauls-journeys|Călătoriile lui Pavel|Paul’s journeys
jerusalem-council|Adunarea din Ierusalim|The council in Jerusalem
pauls-arrest|Pavel arestat și judecat|Paul arrested and tried
shipwreck|Naufragiul lui Pavel|Paul’s shipwreck
end-times|Vremurile din urmă|The end times
seven-churches|Cele șapte biserici|The seven churches
`);
export const TOPICS = read(`
miracles-of-jesus|Minunile lui Isus|Miracles of Jesus
parables|Pildele lui Isus|Parables of Jesus
other-miracles|Alte minuni din Biblie|Other Bible miracles
prayer|Rugăciunea|Prayer
faith|Credința|Faith
love|Dragostea|Love
forgiveness|Iertarea|Forgiveness
salvation|Mântuirea|Salvation
holy-spirit|Duhul Sfânt|The Holy Spirit
wisdom|Înțelepciunea|Wisdom
speech|Vorbirea și limba|Words and the tongue
money|Banii și bogăția|Money and riches
work|Munca și lenea|Work and laziness
friends|Prietenia|Friendship
family|Familia și căsătoria|Family and marriage
children|Copiii Bibliei|Children in the Bible
women|Femeile Bibliei|Women of the Bible
suffering|Suferința și încercările|Suffering and trials
fasting|Postul|Fasting
giving|Dărnicia|Giving
commandments|Poruncile|The commandments
sacrifices|Jertfele|Sacrifices
priesthood|Preoții și leviții|Priests and Levites
tabernacle|Cortul întâlnirii|The tabernacle
temple|Templul|The temple
feasts|Sărbătorile|Feasts
ark|Chivotul legământului|The ark of the covenant
angels|Îngerii|Angels
demons|Diavolul și duhurile rele|The devil and evil spirits
dreams-visions|Visele și vedeniile|Dreams and visions
prophecies|Profețiile|Prophecies
messianic-prophecies|Profeții despre Mesia|Prophecies about the Messiah
wars|Lupte și războaie|Battles and wars
kings|Împărații|Kings
prophets|Profeții|Prophets
apostles|Apostolii|The apostles
church-life|Viața bisericii|Life in the church
baptism|Botezul|Baptism
idols|Idolii|Idols
animals|Animalele Bibliei|Animals of the Bible
plants-food|Plante și mâncare|Plants and food
numbers|Numere și ani|Numbers and years
mountains|Munții Bibliei|Mountains of the Bible
waters|Râuri, lacuri și mări|Rivers, lakes and seas
cities|Cetățile Bibliei|Cities of the Bible
peoples-countries|Popoare și țări|Peoples and countries
family-trees|Neamuri și urmași|Family trees
names|Ce înseamnă numele|What names mean
who-said|Cine a spus?|Who said it?
complete-verse|Completează versetul|Complete the verse
where-written|Unde scrie?|Where is it written?
healing|Vindecările|Healings
deaths|Moartea și înmormântarea|Deaths and burials
clothes-jewels|Haine și podoabe|Clothes and jewels
music|Muzica și cântarea|Music and song
heaven|Cerul și veșnicia|Heaven and eternity
last-judgment|Judecata|Judgment
virtues|Roada și trăirea creștină|Good fruit and Christian living
sins|Păcate și urmările lor|Sins and their results
jobs|Meseriile Bibliei|Jobs in the Bible
`);
/** The feast people look for when they want these events: another word for them in the search. */
export const FEASTS: Record<string, { ro: string; en: string }> = {
  nativity: { ro: "Nașterea Domnului Isus", en: "Christmas" },
  "triumphal-entry": { ro: "Florii", en: "Palm Sunday" },
  crucifixion: { ro: "Vinerea Mare", en: "Good Friday" },
  resurrection: { ro: "Paște", en: "Easter" },
};
