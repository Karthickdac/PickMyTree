import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from 'react';

export type SiteLocale = 'en' | 'ta';

const STORAGE_KEY = 'pick-my-tree-site-language';

const TAMIL: Record<string, string> = {
  'Home': 'முகப்பு',
  'Trees': 'மரங்கள்',
  'Farms': 'பண்ணைகள்',
  'Gifts': 'பரிசுகள்',
  'More': 'மேலும்',
  'Menu': 'பட்டியல்',
  'Choose language': 'மொழியைத் தேர்ந்தெடுக்கவும்',
  'Switch to English': 'ஆங்கிலத்திற்கு மாறவும்',
  'Switch to Tamil': 'தமிழுக்கு மாறவும்',
  'Sign in with mobile': 'உள்நுழைக',
  'My portal': 'என் கணக்கு',
  'Manage farms': 'பண்ணைகளை நிர்வகிக்கவும்',
  'Tree Passport': 'மரத்தின் பயணப் பதிவு',
  'Transparency': 'வெளிப்படைத்தன்மை',
  'Transparency Centre': 'வெளிப்படைத்தன்மை மையம்',
  'Learn': 'கற்றுக்கொள்ளுங்கள்',
  'Learn agriculture': 'விவசாயம் பற்றி அறியுங்கள்',
  'Nourish': 'மரப் பராமரிப்பு',
  'Nourish (optional)': 'மரப் பராமரிப்பு (விருப்பம்)',
  'Corporate gifting': 'நிறுவனப் பரிசுகள்',
  'FAQ': 'அடிக்கடி கேட்கப்படும் கேள்விகள்',
  'Questions': 'கேள்விகள்',
  'Contact': 'தொடர்பு',
  'Catalogue': 'பட்டியல்',
  'Adopt': 'தத்தெடுப்பு',
  'Gifting': 'பரிசளிப்பு',
  'Policies': 'கொள்கைகள்',
  'Privacy notice': 'தனியுரிமை அறிவிப்பு',
  'Terms': 'விதிமுறைகள்',
  'Harvest gifts': 'அறுவடைப் பரிசுகள்',
  'My gift orders': 'என் பரிசு ஆர்டர்கள்',
  'Redeem a gift': 'பரிசைப் பெறுங்கள்',
  'Farm owner sign-in': 'பண்ணை உரிமையாளர் உள்நுழைவு',
  'Talk to our team': 'எங்கள் குழுவுடன் பேசுங்கள்',
  'Farm management': 'பண்ணை நிர்வாகம்',
  'One tree. A closer connection to your harvest.': 'ஒரு மரம். உங்கள் அறுவடையுடன் நெருக்கமான உறவு.',
  'Harvest benefits, fulfilment and costs follow your selected scheme. Yields vary with the season.': 'அறுவடைப் பலன்கள், வழங்கும் முறை மற்றும் செலவுகள் நீங்கள் தேர்ந்தெடுக்கும் திட்டத்தைப் பொறுத்தது. பருவத்துக்கு ஏற்ப மகசூல் மாறும்.',
  'Your selected plan sets harvest options and costs. Actual yields vary by season.': 'நீங்கள் தேர்ந்தெடுக்கும் திட்டமே அறுவடை விருப்பங்களையும் செலவுகளையும் நிர்ணயிக்கும். உண்மையான மகசூல் பருவத்துக்கு ஏற்ப மாறும்.',
  'Your Tree.': 'உங்கள் மரம்.',
  'Your Harvest.': 'உங்கள் அறுவடை.',
  'Your Nature.': 'உங்கள் இயற்கை.',
  'Your Tree. Your Harvest. Your Nature.': 'உங்கள் மரம். உங்கள் அறுவடை. உங்கள் இயற்கை.',
  'One tree for your family · Madurai – Dindigul, Tamil Nadu': 'உங்கள் குடும்பத்திற்காக ஒரு மரம் · மதுரை – திண்டுக்கல், தமிழ்நாடு',
  'Pick a mango, guava or coconut tree rooted in Tamil Nadu. Know its farm, follow its season, and choose how to enjoy its harvest.': 'தமிழ்நாட்டில் உள்ள மா, கொய்யா அல்லது தென்னை மரத்தைத் தேர்ந்தெடுங்கள். அதன் பண்ணையை அறிந்து, பருவத்தைப் பின்தொடர்ந்து, அறுவடையைப் பெறும் முறையைத் தேர்வுசெய்யுங்கள்.',
  'Choose your tree': 'உங்கள் மரத்தைத் தேர்ந்தெடுங்கள்',
  'How it works': 'செயல்முறை',
  'Opening the orchard gate…': 'தோட்டத்தின் விவரங்கள் திறக்கப்படுகின்றன…',
  'Browse the catalogue for current trees': 'தற்போது பட்டியலிடப்பட்டுள்ள மரங்களைப் பாருங்கள்',
  'Species & orchard imagery': 'இனங்கள் மற்றும் தோட்டக் காட்சிப் படங்கள்',
  'ADOPT • GROW • HARVEST': 'தத்தெடுங்கள் • வளருங்கள் • அறுவடை செய்யுங்கள்',
  'Meet each tree by name': 'ஒவ்வொரு மரத்தையும் பெயரால் அறியுங்கள்',
  'Where your tree grows': 'உங்கள் மரம் வளரும் இடம்',
  'Choose, follow, harvest': 'தேர்ந்தெடுங்கள், பின்தொடருங்கள், அறுவடை செய்யுங்கள்',
  'Gift a tree': 'மரத்தைப் பரிசளியுங்கள்',
  'For someone you love': 'நீங்கள் நேசிப்பவருக்காக',
  'The idea, in one breath': 'ஒரே வரியில் எங்கள் நோக்கம்',
  'You don’t subscribe to': 'நீங்கள் சந்தா பெறுவது',
  'You get to know': 'நீங்கள் அறிந்துகொள்வது',
  '. You get to know': '. நீங்கள் அறிந்துகொள்வது',
  'a share of the harvest': 'அறுவடையில் ஒரு பங்கு',
  'a tree': 'ஒரு மரம்',
  'Mango · Guava · Coconut': 'மா · கொய்யா · தென்னை',
  'Growing right now': 'இப்போது வளர்ந்து கொண்டிருக்கிறது',
  'Walk the rows,': 'வரிசைகளில் நடந்து பாருங்கள்,',
  'tree by tree': 'ஒவ்வொரு மரமாக',
  'Every tree has its own page with its variety, farm, photos, harvest plans and current availability.': 'ஒவ்வொரு மரத்தின் பக்கத்திலும் அதன் வகை, பண்ணை, படங்கள், அறுவடைத் திட்டங்கள் மற்றும் தற்போதைய நிலை இருக்கும்.',
  'The farm': 'பண்ணை',
  'Other trees': 'மற்ற மரங்கள்',
  'No tree assigned yet': 'மரம் இன்னும் ஒதுக்கப்படவில்லை',
  'See our farms': 'எங்கள் பண்ணைகளைப் பாருங்கள்',
  'Explore trees': 'மரங்களைப் பாருங்கள்',
  'Explore the farm': 'பண்ணையைப் பாருங்கள்',
  'Choose the tree whose season suits your family.': 'உங்கள் குடும்பத்திற்குப் பொருத்தமான பருவமுள்ள மரத்தைத் தேர்ந்தெடுங்கள்.',
  'The details belong to the tree, not the fine print.': 'முக்கிய விவரங்கள் மரத்தைப் பற்றியவை; சிறிய எழுத்துகளில் மறைக்கப்படவில்லை.',
  'Clear before you choose': 'தேர்வுக்கு முன் தெளிவாக அறியுங்கள்',
  'Open a listed tree to compare the plans currently offered for it. Each plan sets out its harvest quantity or yield basis, fulfilment and applicable terms.': 'ஒரு மரத்தைத் திறந்து அதற்கான திட்டங்களை ஒப்பிடுங்கள். ஒவ்வொரு திட்டமும் அறுவடை அளவு அல்லது மகசூல் அடிப்படை, பெறும் முறை மற்றும் பொருந்தும் விதிகளை விளக்குகிறது.',
  'Compare the plan, tree by tree': 'ஒவ்வொரு மரத்திற்குமான திட்டங்களை ஒப்பிடுங்கள்',
  'Review each available option’s harvest basis, delivery or collection details, and shortfall terms before deciding.': 'முடிவெடுக்கும் முன் ஒவ்வொரு விருப்பத்தின் அறுவடை அளவு, விநியோகம் அல்லது பெற்றுக்கொள்ளும் விவரம், குறைவான அறுவடைக்கான விதிகள் ஆகியவற்றைப் பாருங்கள்.',
  'Order checked at checkout': 'கட்டணத்தின் முன் ஆர்டர் சரிபார்க்கப்படும்',
  'The server verifies the submitted order against current details before it is confirmed. An adoption certificate is available for the tree you adopt.': 'ஆர்டரை உறுதிப்படுத்துவதற்கு முன் தற்போதைய விவரங்களுடன் சரிபார்க்கிறோம். தத்தெடுத்த மரத்திற்கான சான்றிதழைப் பெறலாம்.',
  'A gift can share a tree': 'ஒரு பரிசு மரத்தின் அறுவடையைப் பகிரலாம்',
  'Choose a yield-based gift or a shared-tree entitlement. Each recipient gets an individual QR for their gift; a shared gift is not exclusive ownership of the tree.': 'மகசூல் அடிப்படையிலான பரிசையோ பகிரப்பட்ட மரத்தின் உரிமையையோ தேர்ந்தெடுங்கள். ஒவ்வொருவருக்கும் தனிப்பட்ட QR குறியீடு கிடைக்கும்; பகிரப்பட்ட மரம் ஒருவருக்கே சொந்தமானதல்ல.',
  'Make it a thoughtful gift': 'அன்பான பரிசாக அளியுங்கள்',
  'Yield-based or shared-tree options': 'மகசூல் பங்கு அல்லது பகிரப்பட்ட மரம்',
  'Explore gifting': 'பரிசு விருப்பங்களைப் பாருங்கள்',
  'A gift with a story': 'ஒரு கதையுடன் கூடிய பரிசு',
  'A little piece of the orchard, shared with someone you love.': 'நீங்கள் நேசிப்பவருடன் தோட்டத்தின் ஒரு பகிர்வை அளியுங்கள்.',
  'Give a tree story to follow, and a harvest shaped by the plan you choose.': 'பின்தொடர ஒரு மரத்தின் பயணத்தையும், நீங்கள் தேர்ந்தெடுத்த திட்டத்தின் அறுவடைப் பயனையும் பரிசளியுங்கள்.',
  'Explore tree gifts': 'மரப் பரிசுகளைப் பாருங்கள்',
  'Brand story imagery': 'பிராண்ட் காட்சிப் படம்',
  'A family receiving a Pick My Tree gift box.': 'Pick My Tree பரிசுப் பெட்டியைப் பெறும் குடும்பம்.',
  'A family sharing a Pick My Tree gift box.': 'Pick My Tree பரிசுப் பெட்டியைப் பகிரும் குடும்பம்.',
  'Campaign imagery, not customer or farm-inventory documentation.': 'இவை விளம்பரக் காட்சிகள்; உண்மையான வாடிக்கையாளர் அல்லது பண்ணைச் சரக்கு பதிவுகள் அல்ல.',
  'In motion': 'இயக்கத்தில்',
  'A closer look at the orchard story.': 'தோட்டத்தின் பயணத்தை இன்னும் நெருக்கமாகப் பாருங்கள்.',
  'A short orchard story. Play when you are ready.': 'தோட்டத்தின் சிறிய காணொளி. விரும்பும்போது இயக்குங்கள்.',
  'This is promotional brand footage, not a record of a specific farm, customer or harvest.': 'இது விளம்பரத்திற்கான காணொளி; குறிப்பிட்ட பண்ணை, வாடிக்கையாளர் அல்லது அறுவடையின் பதிவு அல்ல.',
  'Your browser does not support this video.': 'இந்த உலாவியில் காணொளியை இயக்க முடியவில்லை.',
  'A season together': 'ஒரு பருவப் பயணம்',
  'From first look to first fruit.': 'முதல் பார்வையிலிருந்து முதல் பழம் வரை.',
  'Choose': 'தேர்ந்தெடுங்கள்',
  'Browse trees by species and farm. Open a tree to read its plans and full terms.': 'இனம் மற்றும் பண்ணை அடிப்படையில் மரங்களைப் பாருங்கள். திட்டங்களையும் முழு விதிகளையும் படிக்க மரத்தைத் திறக்கவும்.',
  'Follow': 'பின்தொடருங்கள்',
  'Through the season, your tree’s record collects care notes and photos from the farm.': 'பருவம் முழுவதும் பராமரிப்பு குறிப்புகளும் பண்ணைப் படங்களும் உங்கள் மரப் பதிவில் சேரும்.',
  'Harvest': 'அறுவடை',
  'The fruit is picked, weighed or counted, and handled the way your plan describes.': 'பழங்கள் பறிக்கப்பட்டு, எடை அல்லது எண்ணிக்கை பதிவுசெய்யப்பட்டு, உங்கள் திட்டத்தின்படி வழங்கப்படும்.',
  'The full journey': 'முழுப் பயணம்',
  'Where it grows': 'வளரும் இடம்',
  'Red soil, hill wind, and the Madurai–Dindigul orchard belt.': 'செம்மண், மலைக் காற்று, மதுரை–திண்டுக்கல் தோட்டப் பகுதி.',
  'Each farm page shows its trees, photos and general area, so you know where your fruit comes from.': 'ஒவ்வொரு பண்ணைப் பக்கமும் அதன் மரங்கள், படங்கள், பகுதி ஆகியவற்றைக் காட்டும்; உங்கள் பழங்கள் எங்கிருந்து வருகின்றன என்பதை அறியலாம்.',
  'Visit the farms': 'பண்ணைகளைப் பாருங்கள்',
  'Somewhere in the orchard, one tree is waiting for your name.': 'தோட்டத்தில் எங்கோ ஒரு மரம் உங்கள் பெயருக்காகக் காத்திருக்கிறது.',
  'Browse the trees, sign in with your mobile number, and open any tree to see its plans and availability.': 'மரங்களைப் பாருங்கள், மொபைல் எண்ணில் உள்நுழையுங்கள்; திட்டங்களையும் கிடைக்கும் நிலையையும் காண மரத்தைத் திறக்கவும்.',
  'Find your tree': 'உங்கள் மரத்தைக் கண்டறியுங்கள்',
  'Mobile sign-in': 'மொபைல் உள்நுழைவு',
  'Ask us anything': 'எங்களிடம் கேளுங்கள்',
  'Compare harvest plans': 'அறுவடைத் திட்டங்களை ஒப்பிடுங்கள்',
  'Compare each tree’s harvest choices, duration and total price before deciding.': 'முடிவெடுக்கும் முன் ஒவ்வொரு மரத்தின் அறுவடை விருப்பங்கள், காலம், மொத்த விலை ஆகியவற்றை ஒப்பிடுங்கள்.',
  'Compare the price, harvest and features. Each plan names its matching tree and has a one-time fee for the stated duration.': 'விலை, அறுவடை மற்றும் அம்சங்களை ஒப்பிடுங்கள். ஒவ்வொரு திட்டமும் பொருந்தும் மரத்தையும், குறிப்பிடப்பட்ட காலத்திற்கான ஒருமுறை கட்டணத்தையும் காட்டும்.',
  'Available plans': 'கிடைக்கும் திட்டங்கள்',
  'No plan is assigned to': 'இதற்குத் திட்டம் ஒதுக்கப்படவில்லை:',
  'You can still explore each plan and its options, then send our team an enquiry.': 'ஒவ்வொரு திட்டத்தையும் விருப்பங்களையும் பார்த்துவிட்டு எங்கள் குழுவிற்கு விசாரணை அனுப்பலாம்.',
  'You can request access, correction or deletion of your data from your portal under Profile. Requests are recorded and handled by our team; some records may need to be retained where law requires.': 'உங்கள் கணக்கின் சுயவிவரத்தில் தரவைப் பார்வையிட, திருத்த அல்லது நீக்கக் கோரலாம். கோரிக்கைகளைப் பதிவு செய்து எங்கள் குழு கையாளும்; சட்டப்படி சில பதிவுகள் வைத்திருக்கப்படலாம்.',
  'When you submit an enquiry or create an account, we store the details you give us to respond, maintain your profile and operate your account. Authentication is handled by a managed identity provider.': 'விசாரணை அனுப்பும்போதோ கணக்கு உருவாக்கும்போதோ, பதிலளிக்கவும் சுயவிவரத்தைப் பராமரிக்கவும் கணக்கைச் செயல்படுத்தவும் நீங்கள் தரும் விவரங்களைச் சேமிக்கிறோம். உள்நுழைவை நிர்வகிக்கப்பட்ட அடையாளச் சேவை கையாளுகிறது.',
  'Tell us what you are looking for, or explore how adoption works.': 'உங்களுக்கு என்ன தேவை என்று கூறுங்கள் அல்லது தத்தெடுப்பு முறையைப் பாருங்கள்.',
  'Contact Pick My Tree about adoption, gifting, farm visits or partnerships.': 'தத்தெடுப்பு, பரிசளிப்பு, பண்ணைப் பார்வை அல்லது கூட்டாண்மை பற்றி Pick My Tree-ஐத் தொடர்புகொள்ளுங்கள்.',
  'Adoption interest, farm partnerships, visits or anything else. We reply in English or Tamil.': 'தத்தெடுப்பு, பண்ணைக் கூட்டாண்மை, பார்வை அல்லது வேறு கேள்வி எதுவாயினும் எழுதுங்கள். ஆங்கிலம் அல்லது தமிழில் பதிலளிப்போம்.',
  'Send an enquiry': 'விசாரணையை அனுப்புங்கள்',
  'Send an enquiry below, or use Support in your account to follow a conversation.': 'கீழே விசாரணையை அனுப்புங்கள் அல்லது உரையாடலைப் பின்தொடர உங்கள் கணக்கிலுள்ள ஆதரவைப் பயன்படுத்துங்கள்.',
  'Preferred reply language': 'பதில் பெற விரும்பும் மொழி',
  'Name': 'பெயர்',
  'Your name': 'உங்கள் பெயர்',
  'Your name, couple or company': 'உங்கள் பெயர், தம்பதியர் அல்லது நிறுவனம்',
  'Message': 'செய்தி',
  'Message to recipients': 'பெறுநர்களுக்கான செய்தி',
  'Occasion': 'நிகழ்வு',
  'Birthday': 'பிறந்தநாள்',
  'Anniversary': 'ஆண்டு விழா',
  'Personal': 'தனிப்பட்டது',
  'Wedding': 'திருமணம்',
  'Corporate': 'நிறுவனம்',
  'Any occasion': 'எந்த நிகழ்வும்',
  'How many gifts?': 'எத்தனை பரிசுகள்?',
  'Benefit per gift': 'ஒவ்வொரு பரிசின் பயன்',
  'Fee per gift': 'ஒவ்வொரு பரிசின் கட்டணம்',
  'Tax per gift': 'ஒவ்வொரு பரிசின் வரி',
  'Choose your gift': 'உங்கள் பரிசைத் தேர்ந்தெடுங்கள்',
  'Choose a gift': 'ஒரு பரிசைத் தேர்ந்தெடுங்கள்',
  'Choose a different gift': 'வேறு பரிசைத் தேர்ந்தெடுங்கள்',
  'Choose this gift': 'இந்தப் பரிசைத் தேர்ந்தெடுங்கள்',
  'Browse gifts': 'பரிசுகளைப் பாருங்கள்',
  'Published gifts': 'வெளியிடப்பட்ட பரிசுகள்',
  'No published gifts are available right now.': 'தற்போது வெளியிடப்பட்ட பரிசுகள் எதுவும் இல்லை.',
  'Gift campaigns appear here once a scheme is approved for gifting. Tell us the occasion and how many gifts you need and we will help.': 'பரிசளிப்புக்கு ஒரு திட்டம் அனுமதிக்கப்பட்டதும் இங்கே தோன்றும். நிகழ்வையும் தேவையான எண்ணிக்கையையும் கூறுங்கள்; உதவுகிறோம்.',
  'One gift for a friend, a hundred for wedding guests, or a set for your team. Each certificate carries a QR code: the recipient scans it, verifies by mobile OTP and claims a real scheme entitlement, a portion of orchard yield or a place in a shared-tree group. Nobody receives a tree of their own, and recipients never pay.': 'நண்பருக்கு ஒரு பரிசு, திருமண விருந்தினர்களுக்கு நூறு அல்லது உங்கள் குழுவிற்குப் பல பரிசுகள். ஒவ்வொரு சான்றிதழிலும் QR குறியீடு இருக்கும். பெறுபவர் அதை ஸ்கேன் செய்து மொபைல் OTP மூலம் சரிபார்த்து, திட்டத்தின்படி அறுவடைப் பங்கையோ பகிரப்பட்ட மரக் குழுவில் இடத்தையோ பெறலாம். தனிப்பட்ட மர உரிமை வழங்கப்படாது; பெறுபவர்கள் கட்டணம் செலுத்த வேண்டியதில்லை.',
  'Harvest gifts · Personal · Wedding · Corporate · Any occasion': 'அறுவடைப் பரிசுகள் · தனிப்பட்டது · திருமணம் · நிறுவனம் · எந்த நிகழ்வும்',
  'How gifting will work': 'பரிசளிப்பு முறை',
  'Order up to 500 harvest gifts online': '500 அறுவடைப் பரிசுகள் வரை ஆன்லைனில் ஆர்டர் செய்யுங்கள்',
  'Choose a published harvest gift to order certificates for one person, a celebration or a team.': 'ஒருவருக்கோ, விழாவிற்கோ, குழுவிற்கோ சான்றிதழ் ஆர்டர் செய்ய வெளியிடப்பட்ட அறுவடைப் பரிசைத் தேர்ந்தெடுங்கள்.',
  'The server confirms the final total before payment. Recipients never pay anything.': 'கட்டணத்திற்கு முன் இறுதித் தொகை சரிபார்க்கப்படும். பெறுபவர்கள் எதுவும் செலுத்த வேண்டியதில்லை.',
  'Recipient names and contact details stay private to each recipient. You see only whether each certificate has been claimed.': 'பெறுநர்களின் பெயரும் தொடர்பு விவரங்களும் அவர்களுக்கே தனிப்பட்டவை. ஒவ்வொரு சான்றிதழும் பெறப்பட்டதா என்பதை மட்டுமே நீங்கள் காண்பீர்கள்.',
  'Recipient privacy protected — givers see only what is shared.': 'பெறுநரின் தனியுரிமை பாதுகாக்கப்படுகிறது — பகிரப்பட்ட தகவல்களை மட்டுமே வழங்குபவர் காண்பார்.',
  'Print certificates': 'சான்றிதழ்களை அச்சிடுங்கள்',
  'Download certificates': 'சான்றிதழ்களைப் பதிவிறக்குங்கள்',
  'Download numbered PDF certificates in batches of 25 until all are printed.': 'அனைத்தையும் அச்சிடும் வரை, 25 எண்ணிட்ட சான்றிதழ்கள் கொண்ட PDF தொகுதிகளைப் பதிவிறக்குங்கள்.',
  'Each PDF page is one numbered certificate with its own redemption QR. Keep codes private until handed to recipients.': 'PDF-இன் ஒவ்வொரு பக்கமும் தனி எண்ணும் QR குறியீடும் கொண்ட சான்றிதழ். பெறுநரிடம் வழங்கும் வரை குறியீடுகளை ரகசியமாக வைத்திருங்கள்.',
  'Print at 100% scale on A4 landscape for the QR to scan reliably.': 'QR சரியாக ஸ்கேன் ஆக, A4 கிடைமட்டப் பக்கத்தில் 100% அளவில் அச்சிடுங்கள்.',
  'Received a harvest gift?': 'அறுவடைப் பரிசு கிடைத்ததா?',
  'Claim your harvest gift': 'அறுவடைப் பரிசைப் பெறுங்கள்',
  'Claim a harvest gift with your mobile number. Single use, no payment needed.': 'மொபைல் எண்ணைப் பயன்படுத்தி அறுவடைப் பரிசைப் பெறுங்கள். ஒருமுறை மட்டுமே; கட்டணம் தேவையில்லை.',
  'Claim my gift': 'என் பரிசைப் பெறுங்கள்',
  'Claimed': 'பெறப்பட்டது',
  'Claimed to your account': 'உங்கள் கணக்கில் பெறப்பட்டது',
  'Each code can be claimed once.': 'ஒவ்வொரு குறியீட்டையும் ஒருமுறை மட்டுமே பெறலாம்.',
  'Enter a different code': 'வேறு குறியீட்டை உள்ளிடுங்கள்',
  'Different code': 'வேறு குறியீடு',
  'Verify your mobile to claim': 'பெற மொபைலைச் சரிபார்க்கவும்',
  'Continue with mobile OTP': 'மொபைல் OTP மூலம் தொடரவும்',
  'We keep your code safely in this tab while you sign in. No payment is needed.': 'நீங்கள் உள்நுழையும் வரை உங்கள் குறியீடு இந்தத் தாவலில் பாதுகாப்பாக இருக்கும். கட்டணம் தேவையில்லை.',
  'Test': 'சோதனை',
  'Test mode: no real charge.': 'சோதனை முறை: உண்மையான கட்டணம் இல்லை.',
  'Test certificate. Claiming it is a demonstration only and gives no real harvest entitlement.': 'இது சோதனைச் சான்றிதழ். பெறுவது விளக்கத்திற்காக மட்டுமே; உண்மையான அறுவடை உரிமை கிடையாது.',
  'Verify a certificate': 'சான்றிதழைச் சரிபார்க்கவும்',
  'Verify another': 'மற்றொன்றைச் சரிபார்க்கவும்',
  'Check whether a Pick My Tree adoption or harvest gift certificate is genuine.': 'Pick My Tree தத்தெடுப்பு அல்லது அறுவடைப் பரிசுச் சான்றிதழ் உண்மையானதா எனச் சரிபார்க்கவும்.',
  'For privacy, verification never shows names, mobile numbers or addresses.': 'தனியுரிமைக்காக, சரிபார்ப்பில் பெயர், மொபைல் எண் அல்லது முகவரி காட்டப்படாது.',
  'Certificate verification': 'சான்றிதழ் சரிபார்ப்பு',
  'Certificate code': 'சான்றிதழ் குறியீடு',
  'Redeem it here': 'இங்கே பெற்றுக்கொள்ளுங்கள்',
  'Scanning the QR on your certificate opens this page with the code already filled in.': 'சான்றிதழில் உள்ள QR-ஐ ஸ்கேன் செய்தால் குறியீடு நிரப்பப்பட்ட இந்தப் பக்கம் திறக்கும்.',
  'Codes are 20 to 250 characters. Spaces at either end are ignored.': 'குறியீடு 20 முதல் 250 எழுத்துகள் வரை இருக்கலாம். தொடக்க, இறுதி இடைவெளிகள் கணக்கில் எடுத்துக்கொள்ளப்படாது.',
  'Number': 'எண்',
  'Between': 'இடையில்',
  'Enter a whole number from': 'முழு எண்ணை உள்ளிடவும்:',
  'Total': 'மொத்தம்',
  'Status': 'நிலை',
  'Created': 'உருவாக்கப்பட்டது',
  'Activated': 'செயல்படுத்தப்பட்டது',
  'Back': 'பின்செல்',
  'Back to': 'திரும்பிச் செல்லவும்:',
  'Back to home': 'முகப்பிற்குத் திரும்பு',
  'Back to catalogue': 'பட்டியலுக்குத் திரும்பு',
  'Continue': 'தொடரவும்',
  'Retry': 'மீண்டும் முயற்சிக்கவும்',
  'Try again': 'மீண்டும் முயற்சிக்கவும்',
  'Refresh status': 'நிலையைப் புதுப்பிக்கவும்',
  'Check payment status': 'கட்டண நிலையைச் சரிபார்க்கவும்',
  'Payment under review': 'கட்டணம் சரிபார்க்கப்படுகிறது',
  'Order expired': 'ஆர்டர் காலாவதியானது',
  'Order revoked': 'ஆர்டர் ரத்து செய்யப்பட்டது',
  'Start a new order': 'புதிய ஆர்டரைத் தொடங்குங்கள்',
  'Review terms': 'விதிகளைப் பாருங்கள்',
  'Scheme terms, risks and exclusions': 'திட்ட விதிகள், அபாயங்கள் மற்றும் விலக்குகள்',
  'I accept the scheme terms above and understand this is a share of harvest, not ownership of a tree.': 'மேலுள்ள திட்ட விதிகளை ஏற்கிறேன். இது அறுவடைப் பங்கு; மரத்தின் உரிமை அல்ல என்பதைப் புரிந்துகொள்கிறேன்.',
  'I have read the scheme terms, risks and exclusions above, and I understand recipients receive scheme entitlements, not individual trees.': 'மேலுள்ள திட்ட விதிகள், அபாயங்கள், விலக்குகளைப் படித்தேன். பெறுபவர்களுக்கு தனிப்பட்ட மரங்கள் அல்ல, திட்டப் பலன்களே கிடைக்கும் என்பதைப் புரிந்துகொள்கிறேன்.',
  'Your selected scheme’s agreement defines harvest benefits, duration, fulfilment choices, applicable costs, cancellation terms, shortfall remedies and risks. Read that agreement before accepting. Adoption does not transfer ownership of land or trees, and actual yields vary with the season.': 'நீங்கள் தேர்ந்தெடுக்கும் திட்ட ஒப்பந்தம் அறுவடைப் பலன்கள், காலம், வழங்கும் முறை, செலவுகள், ரத்து விதிகள், குறைவான அறுவடைக்கான தீர்வுகள் மற்றும் அபாயங்களை வரையறுக்கிறது. ஏற்கும் முன் ஒப்பந்தத்தைப் படியுங்கள். தத்தெடுப்பால் நிலம் அல்லது மரத்தின் உரிமை மாறாது; உண்மையான மகசூல் பருவத்துக்கு ஏற்ப மாறும்.',
  'Choose a harvest plan, your harvest method, then review and pay.': 'அறுவடைத் திட்டத்தையும் பெறும் முறையையும் தேர்ந்தெடுத்து, விவரங்களைப் பார்த்துக் கட்டணம் செலுத்துங்கள்.',
  'Reserve and pay': 'முன்பதிவு செய்து கட்டணம் செலுத்துங்கள்',
  'Review your order in checkout before paying through Razorpay. Never share your OTP, card PIN or banking password.': 'Razorpay மூலம் கட்டணம் செலுத்தும் முன் ஆர்டரைச் சரிபாருங்கள். OTP, அட்டை PIN அல்லது வங்கி கடவுச்சொல்லை யாரிடமும் பகிர வேண்டாம்.',
  'Your mobile number. One OTP. You’re in.': 'உங்கள் மொபைல் எண். ஒரு OTP. உள்நுழையலாம்.',
  'Welcome.': 'வரவேற்கிறோம்.',
  'Need help?': 'உதவி வேண்டுமா?',
  'Contact us': 'எங்களைத் தொடர்புகொள்ளுங்கள்',
  'Talk to a person,': 'ஒருவரிடம் பேசுங்கள்,',
  'not a funnel': 'விற்பனைச் சுழலில் அல்ல',
  'Find a tree with our team.': 'எங்கள் குழுவுடன் மரத்தைத் தேர்ந்தெடுங்கள்.',
  'Own an orchard? Talk to us': 'தோட்டம் உள்ளதா? எங்களிடம் பேசுங்கள்',
  'Own or manage one of these farms?': 'இந்தப் பண்ணைகளில் ஒன்றின் உரிமையாளர் அல்லது நிர்வாகியா?',
  'Sign in with mobile to order': 'ஆர்டர் செய்ய மொபைலில் உள்நுழையுங்கள்',
  'Sign in with your verified mobile number to edit farm details, trees and photos. Editing needs a role granted by an administrator.': 'பண்ணை விவரங்கள், மரங்கள், படங்களைத் திருத்தச் சரிபார்க்கப்பட்ட மொபைல் எண்ணில் உள்நுழையுங்கள். திருத்த நிர்வாகி வழங்கிய அனுமதி தேவை.',
  '404 · Off the orchard path': '404 · தோட்டப் பாதைக்கு வெளியே',
  'The page may have moved, or the link was mistyped.': 'இந்தப் பக்கம் மாற்றப்பட்டிருக்கலாம் அல்லது இணைப்பு தவறாக இருக்கலாம்.',
  'Plain answers,': 'நேரடியான பதில்கள்,',
  'Choose a plan to try the full checkout. No real money is collected and no adoption or tree reservation is created.': 'முழு கட்டண முறையை முயற்சிக்க ஒரு திட்டத்தைத் தேர்ந்தெடுங்கள். உண்மையான பணம் வசூலிக்கப்படாது; தத்தெடுப்போ மர முன்பதிவோ உருவாகாது.',
  'Razorpay Test Mode. No real money is collected. Use Razorpay’s test payment methods only.': 'Razorpay சோதனை முறை. உண்மையான பணம் வசூலிக்கப்படாது. Razorpay சோதனை கட்டண முறைகளை மட்டும் பயன்படுத்துங்கள்.',
  'If you already paid, it will be confirmed here automatically. Refresh status before paying again.': 'ஏற்கெனவே கட்டணம் செலுத்தியிருந்தால் இங்கே தானாக உறுதிப்படுத்தப்படும். மீண்டும் செலுத்தும் முன் நிலையைப் புதுப்பிக்கவும்.',
  'If you already completed payment, it will be confirmed here automatically. Check status before paying again.': 'கட்டணம் செலுத்தி முடித்திருந்தால் இங்கே தானாக உறுதிப்படுத்தப்படும். மீண்டும் செலுத்தும் முன் நிலையைச் சரிபார்க்கவும்.',
  'Money may have reached us. Do not pay again: we are reconciling it with the payment provider. Quote': 'பணம் எங்களை வந்தடைந்திருக்கலாம். மீண்டும் செலுத்த வேண்டாம்; கட்டண வழங்குநருடன் சரிபார்க்கிறோம். குறிப்பு',
  'This hold ended without a confirmed payment. Nothing was charged for it.': 'உறுதிப்படுத்தப்பட்ட கட்டணம் இல்லாமல் இந்த முன்பதிவு முடிந்தது. இதற்காகப் பணம் வசூலிக்கப்படவில்லை.',
  'Some plan details could not be loaded.': 'சில திட்ட விவரங்களை ஏற்ற முடியவில்லை.',
};

Object.assign(TAMIL, {
  'You don’t subscribe to': 'நீங்கள் சந்தா செலுத்துவது',
  "You don't subscribe to": 'நீங்கள் சந்தா செலுத்துவது',
  'You get to know': 'நீங்கள் அறிந்துகொள்வது',
  ': its code, its farm, its season, and the harvest it gives.': ': அதன் குறியீடு, பண்ணை, பருவம் மற்றும் அது தரும் அறுவடை.',
  'trees listed': 'மரங்கள் பட்டியலிடப்பட்டுள்ளன',
  'Explore our growing region.': 'எங்கள் வளரும் பகுதியைப் பாருங்கள்.',
  'Harvest choices': 'அறுவடை விருப்பங்கள்',
  'A listed tree': 'பட்டியலிடப்பட்ட மரம்',
  'Find your tree.': 'உங்கள் மரத்தைக் கண்டறியுங்கள்.',
  'Harvest plans': 'அறுவடைத் திட்டங்கள்',
  'yet. Each plan below shows the tree it belongs to.': 'இன்னும் இல்லை. கீழே உள்ள ஒவ்வொரு திட்டமும் அதற்குரிய மரத்தைக் காட்டும்.',
  'Tree facts': 'மர விவரங்கள்',
  'Browse trees': 'மரங்களைப் பாருங்கள்',
  'A tree’s life,': 'ஒரு மரத்தின் வாழ்க்கை,',
  'you say yes': 'நீங்கள் ஒப்புக்கொண்டால்',
  'A gift that': 'ஒரு பரிசு',
  'fruits next summer': 'அடுத்த கோடையில் பழம் தரும்',
  'Wedding favours with proof approval before dispatch.': 'அனுப்புவதற்கு முன் ஆதாரப் படங்களை அனுமதியுடன் வழங்கும் திருமணப் பரிசுகள்.',
  'Madurai–Dindigul, Tamil Nadu': 'மதுரை–திண்டுக்கல், தமிழ்நாடு',
  'Payments': 'கட்டணங்கள்',
  'Browsing the catalogue or sending an enquiry does not create an adoption or an obligation to pay. A reservation has a displayed expiry; an adoption is confirmed only after payment has been verified for the selected order.': 'பட்டியலைப் பார்ப்பதோ விசாரணை அனுப்புவதோ தத்தெடுப்பை உருவாக்காது; கட்டணம் செலுத்த வேண்டிய கட்டாயமும் இல்லை. முன்பதிவின் காலாவதி நேரம் காட்டப்படும். தேர்ந்தெடுத்த ஆர்டருக்கான கட்டணம் சரிபார்க்கப்பட்ட பிறகே தத்தெடுப்பு உறுதியாகும்.',
  'or open a case in your customer portal. A support request does not itself execute a refund.': 'அல்லது உங்கள் கணக்கில் ஆதரவு கோரிக்கையைத் தொடங்குங்கள். ஆதரவு கோரிக்கை மட்டும் பணத்திருப்பியைச் செயல்படுத்தாது.',
  'Corporate enquiry': 'நிறுவன விசாரணை',
  '. One certificate per recipient, each claimable once. A single personal gift is fine where the campaign allows it.': '. ஒவ்வொரு பெறுநருக்கும் ஒரு சான்றிதழ்; ஒருமுறை மட்டுமே பெறலாம். பிரசாரம் அனுமதித்தால் தனிப்பட்ட ஒரு பரிசும் வழங்கலாம்.',
  'to': 'க்கு',
  'the gift term begins when your payment is confirmed, not when recipients redeem. Anyone who claims late still finish on the same end date. Sale settlement is not available for gifts.': 'பெறுநர்கள் பரிசைப் பெறும் நாளில் அல்ல, உங்கள் கட்டணம் உறுதிசெய்யப்பட்ட நாளில் திட்டக் காலம் தொடங்கும். தாமதமாகப் பெற்றாலும் முடிவு தேதி மாறாது. பரிசுகளுக்கு விற்பனைத் தொகை வழங்கப்படாது.',
  'Gift orders': 'பரிசு ஆர்டர்கள்',
  'Your harvest gifts': 'உங்கள் அறுவடைப் பரிசுகள்',
  ': terms, risks, exclusions': ': விதிகள், அபாயங்கள், விலக்குகள்',
  'if you contact support.': 'ஆதரவைத் தொடர்புகொண்டால்.',
  'Contact support': 'ஆதரவைத் தொடர்புகொள்ளுங்கள்',
  'Held for': 'முன்பதிவு காலம்:',
  'Certificates': 'சான்றிதழ்கள்',
  'The term started when the giver paid, so it ends on the same date however soon you claim.': 'பரிசளிப்பவர் கட்டணம் செலுத்தியபோது காலம் தொடங்கியது; நீங்கள் எப்போது பெற்றாலும் அதே தேதியில் முடியும்.',
  'View tree': 'மரத்தைப் பாருங்கள்',
  'when contacting support.': 'ஆதரவைத் தொடர்புகொள்ளும்போது.',
  'Continue with mobile': 'மொபைல் மூலம் தொடரவும்',
  'There is no tree planted here.': 'இங்கே மரம் நடப்படவில்லை.',
} as Record<string, string>);

Object.assign(TAMIL, {
  'About harvest gifts': 'அறுவடைப் பரிசுகள் பற்றி',
  'Accepted agreement': 'ஏற்றுக்கொண்ட ஒப்பந்தம்',
  'Adopt a Tree': 'மரத்தைத் தத்தெடுங்கள்',
  'Adopt your tree': 'உங்கள் மரத்தைத் தத்தெடுங்கள்',
  'Adoption active': 'தத்தெடுப்பு செயல்பாட்டில் உள்ளது',
  'Adoption fee': 'தத்தெடுப்புக் கட்டணம்',
  'Adoption interest, farm partnerships, visits or anything else. We reply in English or Tamil.': 'தத்தெடுப்பு, பண்ணைக் கூட்டாண்மை, பார்வை அல்லது வேறு கேள்வி எதுவாயினும் எழுதுங்கள். ஆங்கிலம் அல்லது தமிழில் பதிலளிப்போம்.',
  'Adoption terms, pricing and entitlement are shown per tree once approved. A tree without configured terms says so on its page.': 'அனுமதி கிடைத்ததும் ஒவ்வொரு மரத்திற்குமான விதிமுறைகள், விலை, உரிமைப் பயன்கள் காட்டப்படும். திட்ட விதிகள் இல்லாத மரத்தின் பக்கத்தில் அது தெளிவாகக் குறிப்பிடப்படும்.',
  'Agreement': 'ஒப்பந்தம்',
  'Agriculture is uncertain. We would rather tell you that plainly than sell you certainty a tree cannot give.': 'விவசாயத்தில் நிச்சயமின்மை உண்டு. மரம் தர இயலாத உறுதியை விற்பதைவிட அதை வெளிப்படையாகச் சொல்வோம்.',
  'All field notes': 'அனைத்து களக் குறிப்புகளும்',
  'Ask a question': 'கேள்வி கேளுங்கள்',
  'Ask about this plan': 'இந்தத் திட்டத்தைப் பற்றிக் கேளுங்கள்',
  'Ask about this tree': 'இந்த மரத்தைப் பற்றிக் கேளுங்கள்',
  'Ask us anything': 'எங்களிடம் கேளுங்கள்',
  'Back to': 'திரும்பிச் செல்லுங்கள்:',
  'Between': 'இடையில்',
  'Browse the catalogue or sending an enquiry does not create an adoption or an obligation to pay. A reservation has a displayed expiry; an adoption is confirmed only after payment has been verified for the selected order.': 'பட்டியலைப் பார்ப்பதோ விசாரணை அனுப்புவதோ தத்தெடுப்பை உருவாக்காது; கட்டணம் செலுத்த வேண்டிய கட்டாயமும் இல்லை. முன்பதிவின் காலாவதி நேரம் காட்டப்படும். தேர்ந்தெடுத்த ஆர்டருக்கான கட்டணம் சரிபார்க்கப்பட்ட பிறகே தத்தெடுப்பு உறுதியாகும்.',
  'Browse the catalogue, open a tree profile and compare its harvest schemes. Use online checkout where available, or contact our team about that tree’s availability and options.': 'பட்டியலைப் பார்த்து, மர விவரத்தைத் திறந்து, அறுவடைத் திட்டங்களை ஒப்பிடுங்கள். ஆன்லைன் கட்டணம் கிடைக்கும் இடங்களில் பயன்படுத்துங்கள்; இல்லையெனில் அந்த மரத்தின் நிலை மற்றும் விருப்பங்கள் பற்றி எங்களைத் தொடர்புகொள்ளுங்கள்.',
  'Choose with': 'இதனுடன் தேர்ந்தெடுங்கள்:',
  'Choose a named mango, guava or coconut tree on a Tamil Nadu farm, follow its season, and receive its harvest the way your plan describes.': 'தமிழ்நாட்டுப் பண்ணையில் பெயரிடப்பட்ட மா, கொய்யா அல்லது தென்னை மரத்தைத் தேர்ந்தெடுத்து, அதன் பருவத்தைப் பின்தொடர்ந்து, திட்டத்தில் கூறியபடி அறுவடையைப் பெறுங்கள்.',
  'Claim by': 'பெற வேண்டிய கடைசி நாள்',
  'Claim window': 'பெறும் காலம்',
  'Clear filters': 'வடிகட்டிகளை அழிக்கவும்',
  'Collect at the farm': 'பண்ணையில் பெற்றுக்கொள்ளுங்கள்',
  'Compare schemes': 'திட்டங்களை ஒப்பிடுங்கள்',
  'Contact Pick My Tree about adoption, gifting, farm visits or partnerships.': 'தத்தெடுப்பு, பரிசளிப்பு, பண்ணைப் பார்வை அல்லது கூட்டாண்மை பற்றி Pick My Tree-ஐத் தொடர்புகொள்ளுங்கள்.',
  'Contact our team about farm access and any visit options. Please arrange access before travelling to a farm.': 'பண்ணை அணுகல் மற்றும் பார்வை விருப்பங்கள் பற்றி எங்கள் குழுவிடம் கேளுங்கள். பண்ணைக்குச் செல்வதற்கு முன் அனுமதி பெறுங்கள்.',
  'Continue to claim your gift': 'உங்கள் பரிசைப் பெறத் தொடருங்கள்',
  'Could not load the payment window. Check your connection and try again.': 'கட்டணச் சாளரத்தை ஏற்ற முடியவில்லை. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.',
  'Create a verified account': 'சரிபார்க்கப்பட்ட கணக்கை உருவாக்குங்கள்',
  'Dates matter:': 'தேதிகள் முக்கியம்:',
  'Delivered, collected or sold': 'வழங்கப்பட்டது, பெற்றுக்கொள்ளப்பட்டது அல்லது விற்கப்பட்டது',
  'Delivery': 'விநியோகம்',
  'Delivery (no fee)': 'விநியோகம் (கட்டணம் இல்லை)',
  'Delivery address': 'விநியோக முகவரி',
  'Delivery, no fee': 'விநியோகம், கட்டணம் இல்லை',
  'Delivery, tax inclusive': 'வரி உட்பட விநியோகம்',
  'Depending on the plan, take your fruit home, collect it at the farm, or have it sold and settled to you.': 'திட்டத்தைப் பொறுத்து பழங்களை வீட்டிற்கு பெறலாம், பண்ணையில் பெற்றுக்கொள்ளலாம் அல்லது விற்றுத் தொகையைப் பெறலாம்.',
  'Discover your tree': 'உங்கள் மரத்தை அறிந்துகொள்ளுங்கள்',
  'Do the images show my individual tree?': 'படங்கள் நான் தேர்ந்தெடுத்த மரத்தைக் காட்டுகிறதா?',
  'Download in batches of 25': '25 சான்றிதழ்கள் கொண்ட தொகுதிகளாகப் பதிவிறக்குங்கள்',
  'Download your certificate': 'உங்கள் சான்றிதழைப் பதிவிறக்குங்கள்',
  'Each farm page shows its trees, photos and general area, so you know where your fruit comes from.': 'ஒவ்வொரு பண்ணைப் பக்கமும் அதன் மரங்கள், படங்கள், பொதுவான பகுதியைக் காட்டும்; உங்கள் பழங்கள் எங்கிருந்து வருகின்றன என்பதை அறியலாம்.',
  'Each scheme states term, fee, exact entitlement formula, deductions, risks and remedies — versioned, never edited after you accept.': 'ஒவ்வொரு திட்டமும் காலம், கட்டணம், உரிமைப் பயன் கணக்கீடு, கழிவுகள், அபாயங்கள், தீர்வுகள் ஆகியவற்றைத் தெளிவாகக் குறிப்பிடும். நீங்கள் ஏற்ற பிறகு அந்தப் பதிப்பு மாற்றப்படாது.',
  'Each scheme will state, before you pay, how losses, shortfalls and remedies are handled. We record actual measured quantities and do not promise yields.': 'கட்டணத்திற்கு முன் இழப்புகள், குறைவான மகசூல், தீர்வுகள் எவ்வாறு கையாளப்படும் என்பதைத் திட்டம் கூறும். உண்மையான அளவுகளையே பதிவு செய்கிறோம்; மகசூலுக்கு உத்தரவாதம் அளிப்பதில்லை.',
  'Enter a different code': 'வேறு குறியீட்டை உள்ளிடுங்கள்',
  'Estimate': 'மதிப்பீடு',
  'Every adopted tree gets a private Passport. It contains only evidence captured by people on the farm — never generated or staged media.': 'ஒவ்வொரு தத்தெடுக்கப்பட்ட மரத்திற்கும் தனிப்பட்ட பயணப் பதிவு கிடைக்கும். பண்ணையில் உள்ளவர்கள் பதிவுசெய்த ஆதாரங்கள் மட்டுமே அதில் இருக்கும்; உருவாக்கப்பட்ட அல்லது மேடையமைக்கப்பட்ட படங்கள் இடம்பெறாது.',
  'Explore another tree in the catalogue, or contact us with its tree code.': 'பட்டியலில் உள்ள வேறு மரத்தைப் பாருங்கள் அல்லது மரக் குறியீட்டுடன் எங்களைத் தொடர்புகொள்ளுங்கள்.',
  'Explore mango, guava and coconut trees by farm and variety. Each profile shows its details and availability.': 'பண்ணை மற்றும் வகை அடிப்படையில் மா, கொய்யா, தென்னை மரங்களைப் பாருங்கள். ஒவ்வொரு விவரப் பக்கமும் மரத்தின் தகவலையும் கிடைக்கும் நிலையையும் காட்டும்.',
  'Explore mango, guava and coconut trees by farm, variety and permanent tree code.': 'பண்ணை, வகை மற்றும் நிரந்தர மரக் குறியீடு அடிப்படையில் மா, கொய்யா, தென்னை மரங்களைப் பாருங்கள்.',
  'Explore orchards, growing regions and individually coded trees in the Madurai–Dindigul region.': 'மதுரை–திண்டுக்கல் பகுதியில் உள்ள தோட்டங்கள், வளரும் பகுதிகள், தனித்தனி குறியீடுகள் கொண்ட மரங்களைப் பாருங்கள்.',
  'Explore the growing season.': 'வளரும் பருவத்தை அறிந்துகொள்ளுங்கள்.',
  'Explore tree profiles, farms and growing seasons in the Madurai–Dindigul region.': 'மதுரை–திண்டுக்கல் பகுதியில் உள்ள மர விவரங்கள், பண்ணைகள், வளரும் பருவங்களைப் பாருங்கள்.',
  'Extra care, only when': 'கூடுதல் பராமரிப்பு, நீங்கள் விரும்பினால் மட்டும்',
  'Farm and zone. Exact GPS is masked to protect the farm.': 'பண்ணை மற்றும் பகுதி காட்டப்படும். பண்ணையின் தனியுரிமைக்காகத் துல்லியமான GPS மறைக்கப்படும்.',
  'Farms appear here as soon as a farm manager lists them.': 'பண்ணை நிர்வாகி பட்டியலிட்டதும் இங்கே தோன்றும்.',
  'Field notes for': 'களக் குறிப்புகள்:',
  'Find my gift': 'என் பரிசைக் கண்டறியுங்கள்',
  'Follow its story': 'அதன் பயணத்தைப் பின்தொடருங்கள்',
  'For a question about a tree or its care, speak with our team.': 'மரம் அல்லது அதன் பராமரிப்பு பற்றி கேள்வி இருந்தால் எங்கள் குழுவுடன் பேசுங்கள்.',
  'For questions about an order, cancellation or your personal information,': 'ஆர்டர், ரத்து அல்லது உங்கள் தனிப்பட்ட தகவல் பற்றி கேள்விகள் இருந்தால்,',
  'Fulfilment and acceptance, with support if anything falls short.': 'வழங்கல் மற்றும் பெற்றுக்கொண்ட உறுதிப்படுத்தல்; ஏதேனும் குறை இருந்தால் ஆதரவு கிடைக்கும்.',
  'Gift order': 'பரிசு ஆர்டர்',
  'Gift order not found.': 'பரிசு ஆர்டர் கிடைக்கவில்லை.',
  'Gifts your team will': 'உங்கள் குழுவுக்கான பரிசுகள்',
  'Give someone': 'ஒருவருக்கு அளியுங்கள்',
  'Gross quantity, grades and losses recorded; your allocation calculated using your scheme version.': 'மொத்த அளவு, தரம், இழப்புகள் பதிவு செய்யப்பட்டு, உங்கள் திட்டப் பதிப்பின்படி பங்கு கணக்கிடப்படும்.',
  'Harvest Gift Certificate': 'அறுவடைப் பரிசுச் சான்றிதழ்',
  'Harvest yields vary with weather and season. Sale proceeds also depend on market prices and applicable costs. Review your scheme’s quantities, fulfilment and shortfall terms before choosing.': 'வானிலை மற்றும் பருவத்தால் மகசூல் மாறும். விற்பனைத் தொகையும் சந்தை விலை மற்றும் பொருந்தும் செலவுகளைப் பொறுத்தது. தேர்வுக்கு முன் அளவு, வழங்கும் முறை, குறைவான அறுவடை விதிகளைப் பாருங்கள்.',
  'How you will receive the harvest': 'அறுவடையைப் பெறும் முறை',
  'I accept the scheme terms above and understand this is a share of harvest, not ownership of a tree.': 'மேலுள்ள திட்ட விதிகளை ஏற்கிறேன். இது அறுவடைப் பங்கு; மரத்தின் உரிமை அல்ல என்பதைப் புரிந்துகொள்கிறேன்.',
  'Illustration of the printed layout': 'அச்சிடப்படும் வடிவத்தின் மாதிரி',
  'Meet the farms behind': 'இதற்குப் பின்னுள்ள பண்ணைகளை அறியுங்கள்',
  'Message to recipients': 'பெறுநர்களுக்கான செய்தி',
  'My gifts': 'என் பரிசுகள்',
  'My trees': 'என் மரங்கள்',
  'Name on the certificates': 'சான்றிதழ்களில் இடம்பெறும் பெயர்',
  'Name, farm, season.': 'பெயர், பண்ணை, பருவம்.',
  'Need more than 500, or a bespoke quote?': '500-க்கு மேல் தேவையா அல்லது தனிப்பட்ட விலை மதிப்பீடு வேண்டுமா?',
  'New gift order': 'புதிய பரிசு ஆர்டர்',
  'Nine steps, each one recorded.': 'ஒன்பது படிகள்; ஒவ்வொன்றும் பதிவு செய்யப்படும்.',
  'No gift-eligible harvest option is configured for this scheme. Please contact support before claiming.': 'இந்தத் திட்டத்தில் பரிசாகப் பெறக்கூடிய அறுவடை விருப்பம் அமைக்கப்படவில்லை. பெறுவதற்கு முன் ஆதரவைத் தொடர்புகொள்ளுங்கள்.',
  'No plan is assigned to': 'இதற்குத் திட்டம் ஒதுக்கப்படவில்லை:',
  'Nourish is a separate, optional recommendation from a qualified agronomist — itemised, explained, and entirely yours to decline.': 'தகுதியான வேளாண் நிபுணரின் தனி, விருப்பப் பரிந்துரையே Nourish. விவரங்கள் தெளிவாகக் கூறப்படும்; நீங்கள் மறுக்கலாம்.',
  'Occasion': 'நிகழ்வு',
  'One certificate per recipient, each claimable once. A single personal gift is fine where the campaign allows it.': 'ஒவ்வொரு பெறுநருக்கும் ஒரு சான்றிதழ்; ஒருமுறை மட்டுமே பெறலாம். அந்தப் பிரசாரம் அனுமதித்தால் தனிப்பட்ட ஒரு பரிசும் பெறலாம்.',
  'One tree. A closer connection to your harvest.': 'ஒரு மரம். உங்கள் அறுவடையுடன் நெருக்கமான உறவு.',
  'Online adoption is not open for this tree right now.': 'இந்த மரத்திற்கான ஆன்லைன் தத்தெடுப்பு தற்போது திறக்கப்படவில்லை.',
  'Online availability could not be checked.': 'ஆன்லைன் கிடைக்கும் நிலையைச் சரிபார்க்க முடியவில்லை.',
  'Open for online adoption.': 'ஆன்லைன் தத்தெடுப்புக்குத் திறந்துள்ளது.',
  'Open my gifts': 'என் பரிசுகளைத் திறக்கவும்',
  'Orchard image': 'தோட்டப் படம்',
  'Order checked at checkout': 'கட்டணத்தின் முன் ஆர்டர் சரிபார்க்கப்படும்',
  'Order up to 500 harvest gifts online': '500 அறுவடைப் பரிசுகள் வரை ஆன்லைனில் ஆர்டர் செய்யுங்கள்',
  'Ordering': 'ஆர்டர் செய்கிறது',
  'Own an orchard? Talk to us': 'தோட்டம் உள்ளதா? எங்களிடம் பேசுங்கள்',
  'Own or manage one of these farms?': 'இந்தப் பண்ணைகளில் ஒன்றின் உரிமையாளர் அல்லது நிர்வாகியா?',
  'Payment under review': 'கட்டணம் சரிபார்க்கப்படுகிறது',
  'Personal certificate and recipient page in English or Tamil.': 'ஆங்கிலம் அல்லது தமிழில் தனிப்பட்ட சான்றிதழும் பெறுநர் பக்கமும்.',
  'Pick My Tree': 'Pick My Tree',
  'Plain answers,': 'நேரடியான பதில்கள்,',
  'Productive-stage assessment:': 'உற்பத்தி நிலை மதிப்பீடு:',
  'Quote reference': 'விலை மதிப்பீட்டு எண்',
  'Razorpay Test Mode is available.': 'Razorpay சோதனை முறை கிடைக்கிறது.',
  'Razorpay Test Mode. No real money is collected. Use Razorpay’s test payment methods only.': 'Razorpay சோதனை முறை. உண்மையான பணம் வசூலிக்கப்படாது. Razorpay சோதனை கட்டண முறைகளை மட்டும் பயன்படுத்துங்கள்.',
  'Recipient privacy protected — givers see only what is shared.': 'பெறுநரின் தனியுரிமை பாதுகாக்கப்படுகிறது — பகிரப்பட்ட தகவல்களை மட்டுமே வழங்குபவர் காண்பார்.',
  'Red soil, hill wind, and the Madurai–Dindigul orchard belt.': 'செம்மண், மலைக் காற்று, மதுரை–திண்டுக்கல் தோட்டப் பகுதி.',
  'Redeem by': 'பெற வேண்டிய கடைசி நாள்',
  'Redemption tracking': 'பெறும் நிலை கண்காணிப்பு',
  'Region': 'பகுதி',
  'Register adoption interest': 'தத்தெடுப்பு விருப்பத்தைப் பதிவு செய்யுங்கள்',
  'Reimagining Agriculture. Reconnecting People with Nature. Beginning in the Madurai–Dindigul belt of Tamil Nadu.': 'விவசாயத்தைப் புதிதாகச் சிந்தித்து, மக்களை இயற்கையுடன் இணைக்கிறோம். தமிழ்நாட்டின் மதுரை–திண்டுக்கல் பகுதியில் தொடங்குகிறோம்.',
  'Replies': 'பதில்கள்',
  'Review each available option’s harvest basis, delivery or collection details, and shortfall terms before deciding.': 'முடிவெடுக்கும் முன் ஒவ்வொரு விருப்பத்தின் அறுவடை அளவு, விநியோகம் அல்லது பெற்றுக்கொள்ளும் விவரம், குறைவான அறுவடைக்கான விதிகள் ஆகியவற்றைப் பாருங்கள்.',
  'Review terms': 'விதிகளைப் பாருங்கள்',
  'Scanning the QR on your certificate opens this page with the code already filled in.': 'சான்றிதழில் உள்ள QR-ஐ ஸ்கேன் செய்தால் குறியீடு நிரப்பப்பட்ட இந்தப் பக்கம் திறக்கும்.',
  'Scheme terms, risks and exclusions': 'திட்ட விதிகள், அபாயங்கள் மற்றும் விலக்குகள்',
  'Send an enquiry below, or use Support in your account to follow a conversation.': 'கீழே விசாரணையை அனுப்புங்கள் அல்லது உரையாடலைப் பின்தொடர உங்கள் கணக்கிலுள்ள ஆதரவைப் பயன்படுத்துங்கள்.',
  'Sign in with mobile': 'உள்நுழைக',
  'Sign in with mobile to order': 'ஆர்டர் செய்ய மொபைலில் உள்நுழையுங்கள்',
  'Some plan details could not be loaded.': 'சில திட்ட விவரங்களை ஏற்ற முடியவில்லை.',
  'Species image': 'இனத்தைக் காட்டும் படம்',
  'Start a new order': 'புதிய ஆர்டரைத் தொடங்குங்கள்',
  'Status': 'நிலை',
  'Talk to our team about optional care recommendations. Additional care is never charged without your explicit consent.': 'விருப்பப் பராமரிப்புப் பரிந்துரைகள் பற்றி எங்கள் குழுவிடம் பேசுங்கள். உங்கள் தெளிவான ஒப்புதல் இல்லாமல் கூடுதல் பராமரிப்புக் கட்டணம் வசூலிக்கப்படாது.',
  'Tamil and English both print. Recipient contact details are never requested here; each recipient verifies their own mobile when claiming.': 'தமிழ் மற்றும் ஆங்கிலம் இரண்டிலும் அச்சிடலாம். பெறுநரின் தொடர்பு விவரங்கள் இங்கே கேட்கப்படாது; பரிசைப் பெறும்போது அவரவர் மொபைல் எண்ணைச் சரிபார்ப்பார்கள்.',
  'Tell us what you are looking for, or explore how adoption works.': 'உங்களுக்கு என்ன தேவை என்று கூறுங்கள் அல்லது தத்தெடுப்பு முறையைப் பாருங்கள்.',
  'Test certificate. Claiming it is a demonstration only and gives no real harvest entitlement.': 'இது சோதனைச் சான்றிதழ். பெறுவது விளக்கத்திற்காக மட்டுமே; உண்மையான அறுவடை உரிமை கிடையாது.',
  'Test claim only. This does not give you a real harvest entitlement.': 'இது சோதனைப் பெறுதல் மட்டுமே. உண்மையான அறுவடை உரிமை கிடையாது.',
  'Test gift order. No real money is collected and claims made from these certificates do not create real harvest entitlements.': 'சோதனைப் பரிசு ஆர்டர். உண்மையான பணம் வசூலிக்கப்படாது; இந்தச் சான்றிதழ்களைப் பெறுவதால் உண்மையான அறுவடை உரிமை கிடைக்காது.',
  'Test mode: no real charge.': 'சோதனை முறை: உண்மையான கட்டணம் இல்லை.',
  'The details belong to the tree, not the fine print.': 'முக்கிய விவரங்கள் மரத்தைப் பற்றியவை; சிறிய எழுத்துகளில் மறைக்கப்படவில்லை.',
  'The full journey': 'முழுப் பயணம்',
  'The idea, in one breath': 'ஒரே வரியில் எங்கள் நோக்கம்',
  'The journey': 'பயணம்',
  'The page may have moved, or the link was mistyped.': 'இந்தப் பக்கம் மாற்றப்பட்டிருக்கலாம் அல்லது இணைப்பு தவறாக இருக்கலாம்.',
  'These certificates can no longer be claimed. Contact support about any refund.': 'இந்தச் சான்றிதழ்களை இனி பெற முடியாது. பணத்திருப்பி பற்றி ஆதரவைத் தொடர்புகொள்ளுங்கள்.',
  'These gifts run in payment test mode. Orders and claims are illustrations only: no money is collected and no recipient receives a real entitlement.': 'இந்தப் பரிசுகள் கட்டணச் சோதனை முறையில் உள்ளன. ஆர்டர்களும் பெறுதல்களும் விளக்கத்திற்காக மட்டுமே; பணம் வசூலிக்கப்படாது, உண்மையான உரிமையும் வழங்கப்படாது.',
  'This hold ended without a confirmed payment. Nothing was charged for it.': 'உறுதிப்படுத்தப்பட்ட கட்டணம் இல்லாமல் இந்த முன்பதிவு முடிந்தது. இதற்காகப் பணம் வசூலிக்கப்படவில்லை.',
  'Three rhythms of fruit': 'பழங்களின் மூன்று பருவங்கள்',
  'Trust': 'நம்பிக்கை',
  'Verify another': 'மற்றொன்றைச் சரிபார்க்கவும்',
  'Visit the farms': 'பண்ணைகளைப் பாருங்கள்',
  'We will': 'நாங்கள் செய்வோம்',
  'We will not': 'நாங்கள் செய்யமாட்டோம்',
  'Welcome.': 'வரவேற்கிறோம்.',
  'What comes back from your tree is written down before you begin.': 'தொடங்குவதற்கு முன்பே உங்கள் மரத்திலிருந்து கிடைப்பது என்ன என்பதை எழுதி வைக்கிறோம்.',
  'What we promise is': 'நாங்கள் உறுதியளிப்பது',
  'Where it grows': 'வளரும் இடம்',
  'With warm wishes from': 'அன்பான வாழ்த்துகளுடன்,',
  'You can still explore each plan and its options, then send our team an enquiry.': 'ஒவ்வொரு திட்டத்தையும் விருப்பங்களையும் பார்த்துவிட்டு எங்கள் குழுவிற்கு விசாரணை அனுப்பலாம்.',
  'Your mobile number. One OTP. You’re in.': 'உங்கள் மொபைல் எண். ஒரு OTP. உள்நுழையலாம்.',
  'Your name': 'உங்கள் பெயர்',
  'Your name, couple or company': 'உங்கள் பெயர், தம்பதியர் அல்லது நிறுவனம்',
  'Your tree’s Passport becomes available in your portal once its adoption is active.': 'தத்தெடுப்பு செயல்படுத்தப்பட்டதும் உங்கள் கணக்கில் மரத்தின் பயணப் பதிவைப் பார்க்கலாம்.',
  'Choose a published harvest gift to order certificates for one person, a celebration or a team.': 'ஒருவருக்கோ, விழாவிற்கோ, குழுவிற்கோ சான்றிதழ் ஆர்டர் செய்ய வெளியிடப்பட்ட அறுவடைப் பரிசைத் தேர்ந்தெடுங்கள்.',
  'Corporate teams can order up to 500 online with the company name in the title and message. Larger orders are quoted individually.': 'நிறுவனங்கள் பெயர் மற்றும் செய்தியுடன் 500 பரிசுகள் வரை ஆன்லைனில் ஆர்டர் செய்யலாம். அதற்கு மேற்பட்ட ஆர்டர்களுக்கு தனி விலை மதிப்பீடு வழங்கப்படும்.',
  'Bulk tree-adoption gifting for teams and clients, quoted individually.': 'குழுக்கள் மற்றும் வாடிக்கையாளர்களுக்கான மொத்த மரத் தத்தெடுப்பு பரிசுகள்; தனிப்பட்ட விலை மதிப்பீடு வழங்கப்படும்.',
  'Gift a tree adoption for weddings, birthdays and remembrance. Gift enquiries are open.': 'திருமணம், பிறந்தநாள் அல்லது நினைவுநாளுக்காக மரத் தத்தெடுப்பைப் பரிசளியுங்கள். பரிசு விசாரணைகளை ஏற்கிறோம்.',
  'The server verifies the submitted order against current details before it is confirmed. An adoption certificate is available for the tree you adopt.': 'ஆர்டரை உறுதிப்படுத்துவதற்கு முன் தற்போதைய விவரங்களுடன் சரிபார்க்கிறோம். தத்தெடுத்த மரத்திற்கான சான்றிதழைப் பெறலாம்.',
  'Choose a harvest plan, your harvest method, then review and pay.': 'அறுவடைத் திட்டத்தையும் பெறும் முறையையும் தேர்ந்தெடுத்து, விவரங்களைப் பார்த்துக் கட்டணம் செலுத்துங்கள்.',
  'From one tree to': 'ஒரு மரத்திலிருந்து',
  'A Pick My Tree field note.': 'Pick My Tree களக் குறிப்பு.',
  'a share of the harvest': 'அறுவடையில் ஒரு பங்கு',
  'acres': 'ஏக்கர்',
  'actually follow': 'உண்மையாகப் பின்தொடருங்கள்',
  'and': 'மற்றும்',
  'batches saved': 'தொகுதிகள் சேமிக்கப்பட்டன',
  'claimed': 'பெறப்பட்டது',
  'contact our team': 'எங்கள் குழுவைத் தொடர்புகொள்ளுங்கள்',
  'curious families': 'ஆர்வமுள்ள குடும்பங்கள்',
  'fee ×': 'கட்டணம் ×',
  'fruit': 'பழம்',
  'including the awkward ones': 'சிக்கலான கேள்விகளும் உட்பட',
  'listed trees': 'பட்டியலிடப்பட்ட மரங்கள்',
  'on the record': 'பதிவில்',
  'one honest harvest': 'ஒரு நேர்மையான அறுவடை',
  'smaller and truer': 'சிறியதாகவும் உண்மைக்கு நெருக்கமாகவும்',
  'tax ×': 'வரி ×',
  'within the scheme term': 'திட்டக் காலத்திற்குள்',
  'your harvest': 'உங்கள் அறுவடை',
  'Pick My Tree — Your Tree. Your Harvest. Your Nature.': 'Pick My Tree — உங்கள் மரம். உங்கள் அறுவடை. உங்கள் இயற்கை.',
} as Record<string, string>);

Object.assign(TAMIL, Object.fromEntries([
  ['Illustrative orchard landscape at golden hour', 'மாலை நேரத் தோட்டக் காட்சி (விளக்கப் படம்)'],
  ['Harvest basket imagery', 'அறுவடை கூடையின் காட்சிப் படம்'],
  ['See all trees', 'அனைத்து மரங்களையும் பாருங்கள்'],
  ['A fixed quantity', 'நிலையான அளவு'],
  ['Your plan names a set amount of fruit, in kilograms or nuts, from your tree’s season.', 'உங்கள் மரத்தின் பருவத்தில் கிடைக்கும் பழங்கள் அல்லது காய்களின் குறிப்பிட்ட அளவைத் திட்டம் குறிப்பிடும்.'],
  ['The full actual harvest', 'உண்மையான முழு அறுவடை'],
  ['Whatever your tree truly yields that season, weighed or counted. Good years and lean years alike.', 'அந்தப் பருவத்தில் மரம் உண்மையாக அளிக்கும் விளைச்சல் முழுவதும் எடைபோட்டு அல்லது எண்ணி பதிவு செய்யப்படும். அதிகமோ குறைவோ, இரண்டும் பதிவு செய்யப்படும்.'],
  ['Illustrative harvest basket imagery', 'அறுவடை கூடையின் விளக்கக் காட்சிப் படம்'],
  ['Listed tree', 'பட்டியலிடப்பட்ட மரம்'],
  ['its farm', 'அதன் பண்ணை'],
  ['Brand-story image depicting a family receiving a Pick My Tree gift box.', 'Pick My Tree பரிசுப் பெட்டியைப் பெறும் குடும்பத்தைக் காட்டும் பிராண்ட் காட்சிப் படம்.'],
  ['Brand-story image depicting a family sharing a Pick My Tree gift box.', 'Pick My Tree பரிசுப் பெட்டியைப் பகிரும் குடும்பத்தைக் காட்டும் பிராண்ட் காட்சிப் படம்.'],
  ['Play Pick My Tree promotional orchard footage.', 'Pick My Tree விளம்பரத் தோட்டக் காணொளியை இயக்குங்கள்.'],
  ['Orchard landscape imagery', 'தோட்ட நிலப்பரப்பின் விளக்கப் படம்'],
  ['Explore this farm', 'இந்தப் பண்ணையைப் பாருங்கள்'],
  ['This farm is not listed right now.', 'இந்தப் பண்ணை தற்போது பட்டியலிடப்படவில்லை.'],
  ['Return to farms', 'பண்ணைப் பட்டியலுக்குத் திரும்புங்கள்'],
  ['Return to farms to explore the public orchard directory.', 'பொதுப் பண்ணைப் பட்டியலைப் பார்க்க பண்ணைகள் பகுதிக்குத் திரும்புங்கள்.'],
  ['Farm profile', 'பண்ணை விவரம்'],
  ['Orchard area', 'தோட்டத்தின் பரப்பளவு'],
  ['Listed trees', 'பட்டியலிடப்பட்ட மரங்கள்'],
  ['See trees from this farm', 'இந்தப் பண்ணையின் மரங்களைப் பாருங்கள்'],
  ['Farm practices', 'பண்ணை பராமரிப்பு நடைமுறைகள்'],
  ['From this orchard', 'இந்தத் தோட்டத்திலிருந்து'],
  ['View tree details', 'மர விவரங்களைப் பாருங்கள்'],
  ['No trees are currently listed from this farm.', 'இந்தப் பண்ணையிலிருந்து தற்போது எந்த மரங்களும் பட்டியலிடப்படவில்லை.'],
  ['Browse the full tree catalogue or contact the team with a question.', 'முழு மரப் பட்டியலைப் பாருங்கள் அல்லது கேள்விக்காக எங்கள் குழுவைத் தொடர்புகொள்ளுங்கள்.'],
  ['Tree catalogue', 'மரப் பட்டியல்'],
  ['Search by tree code, variety or farm', 'மரக் குறியீடு, வகை அல்லது பண்ணை மூலம் தேடுங்கள்'],
  ['All species', 'அனைத்து இனங்களும்'],
  ['No trees match your search.', 'உங்கள் தேடலுக்குப் பொருந்தும் மரங்கள் இல்லை.'],
  ['Try another variety, species or tree code, or clear your filters.', 'வேறு வகை, இனம் அல்லது மரக் குறியீட்டை முயற்சிக்கவும்; அல்லது வடிகட்டிகளை அழிக்கவும்.'],
  ['Tell us your preferred fruit and growing region, and we will help you explore the options.', 'உங்களுக்குப் பிடித்த பழத்தையும் வளரும் பகுதியையும் கூறுங்கள்; பொருத்தமான விருப்பங்களைப் பார்க்க உதவுகிறோம்.'],
  ['Tree detail', 'மர விவரம்'],
  ['Tree listing on Pick My Tree.', 'Pick My Tree-இல் பட்டியலிடப்பட்ட மரம்.'],
  ['This tree is not currently listed.', 'இந்த மரம் தற்போது பட்டியலிடப்படவில்லை.'],
  ['Explore the catalogue to find another tree, or contact us with its tree code.', 'வேறு மரத்தைக் கண்டறிய பட்டியலைப் பாருங்கள் அல்லது மரக் குறியீட்டுடன் எங்களைத் தொடர்புகொள்ளுங்கள்.'],
  ['Payments currently run in a non-live environment; no real money is collected.', 'கட்டணங்கள் தற்போது சோதனைச் சூழலில் மட்டுமே இயங்குகின்றன; உண்மையான பணம் வசூலிக்கப்படுவதில்லை.'],
  ['No harvest plan is published yet.', 'அறுவடைத் திட்டம் இன்னும் வெளியிடப்படவில்லை.'],
  ['Tell us what you are looking for and our team will help, or explore other trees.', 'உங்களுக்கு என்ன தேவை என்று கூறுங்கள்; எங்கள் குழு உதவும். அல்லது மற்ற மரங்களைப் பாருங்கள்.'],
  ['For this tree', 'இந்த மரத்திற்காக'],
  ['Assigned to', 'ஒதுக்கப்பட்டது'],
  ['Choose this plan', 'இந்தத் திட்டத்தைத் தேர்ந்தெடுங்கள்'],
  ['Explore this plan', 'இந்தத் திட்டத்தைப் பாருங்கள்'],
  ['Not recorded', 'பதிவு செய்யப்படவில்லை'],
  ['Estimated age', 'மதிப்பிடப்பட்ட வயது'],
  ['Last inspected', 'கடைசியாக ஆய்வு செய்த தேதி'],
  ['From choosing a verified tree to a measured, reconciled harvest share — the full Pick My Tree journey.', 'சரிபார்க்கப்பட்ட மரத்தைத் தேர்ந்தெடுப்பதிலிருந்து அளவிடப்பட்ட அறுவடைப் பங்கைப் பெறுவது வரை — Pick My Tree-இன் முழுப் பயணம்.'],
  ['Mango species imagery', 'மா இனத்தைக் காட்டும் விளக்கப் படம்'],
  ['Assessment', 'மதிப்பீடு'],
  ['Expert recommendation', 'நிபுணர் பரிந்துரை'],
  ['Choose a scheme for a fixed harvest quantity or the full actual yield of a tree. Delivery, collection or sale of the harvest and settlement of proceeds depend on the selected scheme. Review its costs, terms and risks before paying. Adoption does not transfer land or tree ownership.', 'நிலையான அறுவடை அளவுக்கான திட்டத்தையோ அல்லது மரத்தின் உண்மையான முழு மகசூலுக்கான திட்டத்தையோ தேர்ந்தெடுக்கவும். அறுவடையை விநியோகிப்பது, பெற்றுக்கொள்வது அல்லது விற்று வருவாயை வழங்குவது தேர்ந்தெடுத்த திட்டத்தைப் பொறுத்தது. செலவு, விதிகள், அபாயங்களைப் பார்த்த பிறகே கட்டணம் செலுத்துங்கள். தத்தெடுப்பால் நிலம் அல்லது மர உரிமை மாறாது.'],
  ['Your profile, delivery address and communication preferences in English or Tamil.', 'உங்கள் சுயவிவரம், விநியோக முகவரி மற்றும் தகவல் தொடர்பு விருப்பங்களை ஆங்கிலம் அல்லது தமிழில் அமைக்கலாம்.'],
  ['Saved delivery addresses', 'சேமித்த விநியோக முகவரிகள்'],
  ['Use a saved address', 'சேமித்த முகவரியைப் பயன்படுத்துங்கள்'],
  ['Choose a saved address', 'சேமித்த முகவரியைத் தேர்ந்தெடுக்கவும்'],
  ['Your default address will prefill delivery checkout.', 'உங்கள் இயல்புநிலை முகவரி விநியோக கட்டணப் படிவத்தில் தானாக நிரப்பப்படும்.'],
  ['No saved delivery addresses yet.', 'விநியோக முகவரிகள் இன்னும் சேமிக்கப்படவில்லை.'],
  ['Add address', 'முகவரியைச் சேர்க்கவும்'],
  ['Address label', 'முகவரி பெயர்'],
  ['Recipient name', 'பெறுநரின் பெயர்'],
  ['Make default', 'இயல்புநிலையாக அமைக்கவும்'],
  ['Remove', 'நீக்கவும்'],
  ['Complete each saved address', 'ஒவ்வொரு முகவரியையும் முழுமையாக நிரப்பவும்'],
  ['Choose one default address', 'ஒரு இயல்புநிலை முகவரியைத் தேர்ந்தெடுக்கவும்'],
  ['Your personal data', 'உங்கள் தனிப்பட்ட தரவு'],
  ['Download your profile, orders, support conversations, notifications and consent history.', 'உங்கள் சுயவிவரம், ஆர்டர்கள், உதவி உரையாடல்கள், அறிவிப்புகள், ஒப்புதல் வரலாற்றைப் பதிவிறக்குங்கள்.'],
  ['Download my data', 'எனது தரவைப் பதிவிறக்குங்கள்'],
  ['Reserve with a short hold', 'குறுகிய கால முன்பதிவு'],
  ['A time-limited hold prevents two families adopting the same exclusive tree.', 'ஒரே தனிப்பட்ட மரத்தை இரு குடும்பங்கள் தத்தெடுப்பதைத் தடுக்க, குறிப்பிட்ட காலத்திற்கு முன்பதிவு செய்யப்படும்.'],
  ['Review and pay securely', 'சரிபார்த்துப் பாதுகாப்பாகச் செலுத்துங்கள்'],
  ['Where online adoption is available, review the itemised total and agreement, then pay through Razorpay. Your order confirms the payment status.', 'ஆன்லைன் தத்தெடுப்பு கிடைக்கும் இடங்களில், தொகை விவரங்களையும் ஒப்பந்தத்தையும் பார்த்து Razorpay மூலம் செலுத்துங்கள். கட்டண நிலை ஆர்டரில் உறுதிப்படுத்தப்படும்.'],
  ['Open your Tree Passport', 'உங்கள் மரப் பயணப் பதிவைத் திறக்கவும்'],
  ['A private record of identity, inspections, care and moderated field updates.', 'மர அடையாளம், ஆய்வுகள், பராமரிப்பு, சரிபார்க்கப்பட்ட களப் புதுப்பிப்புகள் அடங்கிய தனிப்பட்ட பதிவு.'],
  ['Follow the season', 'பருவத்தைப் பின்தொடருங்கள்'],
  ['Flowering, fruit set, care tasks and any weather events, logged by people on the farm.', 'பூப்பது, காய் பிடிப்பது, பராமரிப்புப் பணிகள், வானிலை நிகழ்வுகள் ஆகியவற்றை பண்ணையில் உள்ளவர்கள் பதிவு செய்வார்கள்.'],
  ['Harvest, weighed and reconciled', 'அறுவடை அளவிடப்பட்டு கணக்கிடப்படும்'],
  ['Pickup or delivery', 'பெற்றுக்கொள்ளுதல் அல்லது விநியோகம்'],
  ['Our farms', 'எங்கள் பண்ணைகள்'],
  ['Orchard landscape', 'தோட்ட நிலப்பரப்பு'],
  ['No farm is listed right now.', 'தற்போது பண்ணை எதுவும் பட்டியலிடப்படவில்லை.'],
  ['Owner or operator documentation, agreement validity and expiry alerts.', 'உரிமையாளர் அல்லது நிர்வாகியின் ஆவணங்கள், ஒப்பந்தச் செல்லுபடி, காலாவதி அறிவிப்புகள்.'],
  ['Named farm manager, emergency contacts and a scoped field team.', 'பெயரிடப்பட்ட பண்ணை நிர்வாகி, அவசரத் தொடர்புகள், வரையறுக்கப்பட்ட களக் குழு.'],
  ['What the private Tree Passport records for every adopted Pick My Tree tree.', 'Pick My Tree-இல் தத்தெடுக்கப்பட்ட ஒவ்வொரு மரத்திற்கும் தனிப்பட்ட பயணப் பதிவு எதைச் சேமிக்கிறது.'],
  ['Permanent tree code, species, variety, estimated age and registration photo set.', 'நிரந்தர மரக் குறியீடு, இனம், வகை, மதிப்பிடப்பட்ட வயது, பதிவு நேரப் படங்கள்.'],
  ['Dated condition and productive-stage assessments with the inspector role.', 'தேதியுடன் கூடிய மரநிலை மற்றும் உற்பத்தி நிலை மதிப்பீடுகள்; ஆய்வாளர் பொறுப்புடன் பதிவு செய்வார்.'],
  ['Care log', 'பராமரிப்புப் பதிவு'],
  ['Tasks and evidence with capture versus upload times, moderated before you see them.', 'பணிகள் மற்றும் ஆதாரங்கள் எடுக்கப்பட்ட, பதிவேற்றப்பட்ட நேரங்களுடன் சேர்க்கப்படும்; நீங்கள் பார்ப்பதற்கு முன் சரிபார்க்கப்படும்.'],
  ['Flowering, fruit set and readiness milestones, as they actually happen.', 'பூப்பது, காய் பிடிப்பது, அறுவடைக்குத் தயாராவது ஆகியவை நிகழும்போது பதிவு செய்யப்படும்.'],
  ['Measured quantities, grades, losses, and your reconciled allocation.', 'அளவிடப்பட்ட அளவுகள், தரம், இழப்புகள், உங்களுக்கான கணக்கிட்ட பங்கு.'],
  ['Coconut palm imagery', 'தென்னை மரத்தின் விளக்கப் படம்'],
  ['What Pick My Tree will and will not claim, and the gates that must be closed before launch.', 'Pick My Tree எதை உறுதியளிக்கும், எதை உறுதியளிக்காது; தொடங்குவதற்கு முன் நிறைவேற்ற வேண்டிய நிபந்தனைகள்.'],
  ['Show estimates and actual measured quantities separately', 'மதிப்பீடுகளையும் உண்மையாக அளவிடப்பட்ட அளவுகளையும் தனித்தனியாகக் காட்டுங்கள்'],
  ['Record crop losses, rejects and retentions with reasons', 'பயிர் இழப்புகள், நிராகரிப்புகள், தக்கவைத்த அளவுகளை காரணங்களுடன் பதிவு செய்யுங்கள்'],
  ['Keep immutable versions of every scheme you accept', 'நீங்கள் ஏற்ற ஒவ்வொரு திட்டத்தின் மாற்றமுடியாத பதிப்பையும் வைத்திருங்கள்'],
  ['Correct mistakes with visible, dated correction entries', 'தவறுகளைத் தேதியுடன் தெளிவாகக் காட்டப்படும் திருத்தப் பதிவுகளால் சரிசெய்யுங்கள்'],
  ['Distinguish species imagery from verified tree photographs', 'இன விளக்கப் படங்களையும் சரிபார்க்கப்பட்ட மரப் படங்களையும் வேறுபடுத்திக் காட்டுங்கள்'],
  ['Promise a yield, a return or a resale value', 'மகசூல், வருமானம் அல்லது மறுவிற்பனை மதிப்பை உத்தரவாதம் செய்யுங்கள்'],
  ['Transfer land or tree title', 'நிலம் அல்லது மர உரிமையை மாற்றுங்கள்'],
  ['Publish generated photos as field evidence', 'உருவாக்கப்பட்ட படங்களை கள ஆதாரமாக வெளியிடுங்கள்'],
  ['List a farm or tree before it is verified', 'சரிபார்க்கும் முன் பண்ணையையோ மரத்தையோ பட்டியலிடுங்கள்'],
  ['Make Nourish a condition of core care', 'அடிப்படைப் பராமரிப்புக்கு Nourish-ஐ கட்டாயமாக்குங்கள்'],
  ['Plain-language notes on mango, guava and coconut cultivation in Tamil Nadu.', 'தமிழ்நாட்டில் மா, கொய்யா, தென்னை சாகுபடி பற்றிய எளிய குறிப்புகள்.'],
  ['Seasons, care and harvest explained in plain language, reviewed before publication.', 'பருவங்கள், பராமரிப்பு, அறுவடை ஆகியவை எளிய மொழியில் விளக்கப்பட்டு வெளியீட்டுக்கு முன் சரிபார்க்கப்படும்.'],
  ['Article not found.', 'கட்டுரை கிடைக்கவில்லை.'],
  ['It may have been unpublished for revision.', 'திருத்தத்திற்காக அது தற்காலிகமாக நீக்கப்பட்டிருக்கலாம்.'],
  ['Nourish — optional extra care', 'Nourish — விருப்பமான கூடுதல் பராமரிப்பு'],
  ['Optional, expert-approved additional nutrition for your adopted tree. Never a condition of core care.', 'தத்தெடுத்த மரத்திற்கான விருப்பமான, நிபுணர் அனுமதித்த கூடுதல் ஊட்டச்சத்து. அடிப்படைப் பராமரிப்புக்கு இது கட்டாயமல்ல.'],
  ['Nourish · optional', 'Nourish · விருப்பம்'],
  ['Core care is always funded by your adoption. Nourish is a separate, optional recommendation from a qualified agronomist — itemised, explained, and entirely yours to decline.', 'தத்தெடுப்புக் கட்டணம் அடிப்படைப் பராமரிப்பை எப்போதும் உள்ளடக்கும். Nourish என்பது தகுதியான வேளாண் நிபுணரின் தனி விருப்பப் பரிந்துரை; செலவுகள் விளக்கப்படும், நீங்கள் மறுக்கலாம்.'],
  ['Guava species imagery', 'கொய்யா இனத்தைக் காட்டும் விளக்கப் படம்'],
  ['A field observation or inspection notes a specific need.', 'களக் கண்காணிப்பு அல்லது ஆய்வு ஒரு குறிப்பிட்ட தேவையைப் பதிவு செய்கிறது.'],
  ['Purpose, product, dose, timing, safety restrictions and itemised cost — approved by a qualified agronomist.', 'நோக்கம், தயாரிப்பு, அளவு, நேரம், பாதுகாப்புக் கட்டுப்பாடுகள், செலவுகள் ஆகியவற்றைத் தகுதியான வேளாண் நிபுணர் அனுமதிப்பார்.'],
  ['Your decision', 'உங்கள் முடிவு'],
  ['Approve and pay, or decline. Declining never reduces core care or affects your harvest share.', 'ஏற்று கட்டணம் செலுத்துங்கள் அல்லது மறுக்குங்கள். மறுப்பதால் அடிப்படைப் பராமரிப்போ அறுவடைப் பங்கோ பாதிக்கப்படாது.'],
  ['Verified application', 'சரிபார்க்கப்பட்ட பயன்பாடு'],
  ['Batch checks, application evidence and manager verification before you are notified.', 'தொகுதி சரிபார்ப்பு, பயன்பாட்டு ஆதாரம், நிர்வாகி உறுதிப்படுத்தல் முடிந்த பிறகு உங்களுக்கு அறிவிக்கப்படும்.'],
  ['Recommended, purchased and applied quantities are shown separately.', 'பரிந்துரைக்கப்பட்ட, வாங்கப்பட்ட, பயன்படுத்தப்பட்ட அளவுகள் தனித்தனியாகக் காட்டப்படும்.'],
  ['Recommendations are never autonomous prescriptions.', 'பரிந்துரைகள் தானாகவே வழங்கப்படும் மருந்துச் சீட்டுகள் அல்ல.'],
  ['Weddings, naming ceremonies, anniversaries, remembrance. Tell us the occasion and we will come back with what is genuinely possible — no instant checkout until gifting operations are approved.', 'திருமணம், பெயர்சூட்டு விழா, ஆண்டு விழா, நினைவுநாள் ஆகியவற்றுக்கு பரிசளிக்கலாம். நிகழ்வைச் சொல்லுங்கள்; உண்மையில் சாத்தியமான விருப்பங்களைத் தெரிவிப்போம். பரிசளிப்பு அனுமதிக்கப்படும் வரை உடனடி கட்டணம் இல்லை.'],
  ['Send gift enquiry', 'பரிசு விசாரணையை அனுப்புங்கள்'],
  ['Bulk adoptions with recipient pages, co-branded certificates and corporate invoicing. Quoted individually against real verified inventory.', 'பெறுநர் பக்கங்கள், இணை-பிராண்ட் சான்றிதழ்கள், நிறுவன விலைப்பட்டியலுடன் மொத்தத் தத்தெடுப்பு. சரிபார்க்கப்பட்ட உண்மையான இருப்பின் அடிப்படையில் தனி விலை வழங்கப்படும்.'],
  ['Tiered by quantity and inventory.', 'அளவு மற்றும் இருப்பைப் பொறுத்து நிலை விலை.'],
  ['Artwork and certificate approval with change deadlines.', 'கலைப்படைப்பு மற்றும் சான்றிதழ் அனுமதி; மாற்றங்களுக்கான கடைசி தேதியுடன்.'],
  ['Bulk upload, scheduled dispatch and redemption.', 'மொத்தப் பதிவேற்றம், திட்டமிட்ட அனுப்புதல், பரிசு பெறுதல்.'],
  ['Recipient engagement, never their private data.', 'பெறுநருடன் தொடர்பு; அவர்களின் தனிப்பட்ட தரவு அல்ல.'],
  ['Request a corporate quote', 'நிறுவன விலை மதிப்பீட்டைக் கோருங்கள்'],
  ['How do harvest schemes work?', 'அறுவடைத் திட்டங்கள் எவ்வாறு செயல்படுகின்றன?'],
  ['How do I adopt a tree?', 'மரத்தை எவ்வாறு தத்தெடுப்பது?'],
  ['What if my tree has a poor season?', 'என் மரத்தில் குறைவான அறுவடை இருந்தால் என்ன நடக்கும்?'],
  ['Where are the farms?', 'பண்ணைகள் எங்கே உள்ளன?'],
  ['Images labelled Species image or Orchard image show a species or setting, not evidence of an individual tree. Verified tree photos belong on the tree profile and in its private Passport. Farm managers can upload and replace catalogue images.', 'Species image அல்லது Orchard image என்று குறிக்கப்பட்ட படங்கள் இனத்தையோ சூழலையோ மட்டுமே காட்டும்; குறிப்பிட்ட மரத்திற்கான ஆதாரம் அல்ல. சரிபார்க்கப்பட்ட மரப் படங்கள் அதன் விவரப் பக்கத்திலும் தனிப்பட்ட பயணப் பதிவிலும் இடம்பெறும். பண்ணை நிர்வாகிகள் பட்டியல் படங்களைப் பதிவேற்றி மாற்றலாம்.'],
  ['Is Nourish required?', 'Nourish கட்டாயமா?'],
  ['Never. It is optional extra care, and declining has no effect on core care or your harvest share.', 'இல்லை. இது விருப்பமான கூடுதல் பராமரிப்பு. மறுப்பதால் அடிப்படைப் பராமரிப்போ அறுவடைப் பங்கோ பாதிக்கப்படாது.'],
  ['Can I visit my tree?', 'என் மரத்தைப் பார்க்கலாமா?'],
  ['Plain answers about adopting a tree with Pick My Tree.', 'Pick My Tree மரத் தத்தெடுப்பு பற்றிய நேரடியான பதில்கள்.'],
  ['If yours is not here, ask us directly.', 'உங்கள் கேள்வி இங்கே இல்லையெனில் நேரடியாக எங்களிடம் கேளுங்கள்.'],
  ['How Pick My Tree uses account and enquiry information, and how to contact us about your data.', 'கணக்கு மற்றும் விசாரணைத் தகவல்களை Pick My Tree எவ்வாறு பயன்படுத்துகிறது, உங்கள் தரவு பற்றி எங்களை எவ்வாறு தொடர்புகொள்வது.'],
  ['Using Pick My Tree and reviewing the terms of your selected harvest scheme.', 'Pick My Tree-ஐப் பயன்படுத்துதல் மற்றும் தேர்ந்தெடுத்த அறுவடைத் திட்ட விதிகளைப் பார்ப்பது.'],
  ['Your information', 'உங்கள் தகவல்'],
  ['Using Pick My Tree', 'Pick My Tree-ஐப் பயன்படுத்துதல்'],
  ['Terms of service', 'சேவை விதிமுறைகள்'],
  ['How we use the information you share, and how to raise a question about your data.', 'நீங்கள் பகிரும் தகவல்களை எவ்வாறு பயன்படுத்துகிறோம், உங்கள் தரவு பற்றி எவ்வாறு கேள்வி எழுப்புவது.'],
  ['Understand your selected scheme, harvest choices and order before making a payment.', 'கட்டணம் செலுத்தும் முன் தேர்ந்தெடுத்த திட்டம், அறுவடை விருப்பங்கள், ஆர்டர் ஆகியவற்றைப் புரிந்துகொள்ளுங்கள்.'],
  ['Orchard imagery', 'தோட்டக் காட்சிப் படம்'],
  ['Online payment is not available right now.', 'ஆன்லைன் கட்டணம் தற்போது கிடைக்கவில்லை.'],
  ['Certificate printing is not ready yet.', 'சான்றிதழ் அச்சிடுதல் இன்னும் தயாராகவில்லை.'],
  ['Scheme terms are not published for this gift.', 'இந்தப் பரிசுக்கான திட்ட விதிகள் வெளியிடப்படவில்லை.'],
  ['Not enough harvest allocation remains for the minimum order.', 'குறைந்தபட்ச ஆர்டருக்குப் போதுமான அறுவடைப் பங்கு இல்லை.'],
  ['A published gift built on a real scheme, with its benefit, price and terms.', 'உண்மையான திட்டத்தின் பலன், விலை, விதிகளுடன் வெளியிடப்பட்ட பரிசு.'],
  ['Pay once', 'ஒருமுறை செலுத்துங்கள்'],
  ['One order covers every recipient, from 1 to 500. The gift term starts when payment is confirmed.', '1 முதல் 500 பெறுநர்கள் வரை ஒரே ஆர்டர் போதும். கட்டணம் உறுதிசெய்யப்பட்டதும் பரிசுத் திட்டக் காலம் தொடங்கும்.'],
  ['Recipients claim', 'பெறுநர்கள் பெற்றுக்கொள்வார்கள்'],
  ['Scan, verify mobile by OTP, claim before the redemption deadline.', 'ஸ்கேன் செய்து, OTP மூலம் மொபைலைச் சரிபார்த்து, கடைசி தேதிக்கு முன் பெற்றுக்கொள்ளுங்கள்.'],
  ['No gifts are open for ordering yet.', 'ஆர்டர் செய்யக்கூடிய பரிசுகள் இன்னும் இல்லை.'],
  ['Per gift', 'ஒவ்வொரு பரிசுக்கும்'],
  ['Hands holding freshly picked fruit', 'பறித்த பழங்களை ஏந்திய கைகள்'],
  ['This gift or its scheme terms changed while you were reviewing. Refresh the page to see the current terms.', 'நீங்கள் பார்க்கும்போது இந்தப் பரிசு அல்லது திட்ட விதிகள் மாறிவிட்டன. தற்போதைய விதிகளைப் பார்க்கப் பக்கத்தைப் புதுப்பிக்கவும்.'],
  ['Your details', 'உங்கள் விவரங்கள்'],
  ['Terms & pay', 'விதிகள் மற்றும் கட்டணம்'],
  ['Order steps', 'ஆர்டர் படிகள்'],
  ['A person, a couple, or your company', 'ஒருவர், தம்பதியர் அல்லது உங்கள் நிறுவனம்'],
  ['Occasion presets', 'நிகழ்வு விருப்பங்கள்'],
  ['Redeem within', 'இதற்குள் பெற்றுக்கொள்ளுங்கள்'],
  ['Harvest options for recipients', 'பெறுநர்களுக்கான அறுவடை விருப்பங்கள்'],
  ['Farm pickup', 'பண்ணையில் பெற்றுக்கொள்ளுதல்'],
  ['None configured', 'எதுவும் அமைக்கப்படவில்லை'],
  ['Your harvest gift orders, payments and printed certificates.', 'உங்கள் அறுவடைப் பரிசு ஆர்டர்கள், கட்டணங்கள், அச்சிட்ட சான்றிதழ்கள்.'],
  ['No gift orders yet.', 'பரிசு ஆர்டர்கள் இன்னும் இல்லை.'],
  ['It may belong to a different account.', 'இது வேறு கணக்கைச் சேர்ந்ததாக இருக்கலாம்.'],
  ['Live payment keys cannot be used for a test gift order.', 'நேரடி கட்டண விசைகளைச் சோதனைப் பரிசு ஆர்டருக்குப் பயன்படுத்த முடியாது.'],
  ['Test payment ·', 'சோதனைக் கட்டணம் ·'],
  ['Test ·', 'சோதனை ·'],
  ['Confirming your payment with our server. Do not pay again.', 'உங்கள் கட்டணத்தை எங்கள் சேவையகம் உறுதிப்படுத்துகிறது. மீண்டும் செலுத்த வேண்டாம்.'],
  ['Payment received. Waiting for final confirmation; this page refreshes automatically.', 'கட்டணம் பெறப்பட்டது. இறுதி உறுதிப்படுத்தலுக்காகக் காத்திருக்கிறது; இந்தப் பக்கம் தானாகப் புதுப்பிக்கப்படும்.'],
  ['We could not confirm the payment with our server. Check status instead of paying again.', 'எங்கள் சேவையகத்தால் கட்டணத்தை உறுதிப்படுத்த முடியவில்லை. மீண்டும் செலுத்தாமல் நிலையைச் சரிபார்க்கவும்.'],
  ['Payment window closed. Your order is still held; you can pay before it expires.', 'கட்டணச் சாளரம் மூடப்பட்டது. ஆர்டர் இன்னும் முன்பதிவில் உள்ளது; காலாவதியாகும் முன் செலுத்தலாம்.'],
  ['Not yet', 'இன்னும் இல்லை'],
  ['Term ends', 'திட்டக் காலம் முடியும் நாள்'],
  ['Recipients redeem by', 'பெறுநர்கள் பெற வேண்டிய கடைசி நாள்'],
  ['Set when payment is confirmed', 'கட்டணம் உறுதிசெய்யும்போது அமைக்கப்படும்'],
  ['Test payment confirmed.', 'சோதனைக் கட்டணம் உறுதிசெய்யப்பட்டது.'],
  ['Payment confirmed by our server.', 'எங்கள் சேவையகம் கட்டணத்தை உறுதிப்படுத்தியது.'],
  ['Confirming payment', 'கட்டணத்தை உறுதிப்படுத்துகிறது'],
  ['Retry payment', 'மீண்டும் கட்டணம் செலுத்துங்கள்'],
  ['Saved · download again', 'சேமிக்கப்பட்டது · மீண்டும் பதிவிறக்குங்கள்'],
  ['Type the redemption code under the QR', 'QR குறியீட்டின் கீழுள்ள பெறுதல் குறியீட்டை உள்ளிடுங்கள்'],
  ['Redeem your harvest gift', 'உங்கள் அறுவடைப் பரிசைப் பெற்றுக்கொள்ளுங்கள்'],
  ['We could not find a gift for this code. Check it and try again.', 'இந்தக் குறியீட்டுடன் பரிசைக் கண்டறிய முடியவில்லை. சரிபார்த்து மீண்டும் முயற்சிக்கவும்.'],
  ['Gift claimed', 'பரிசு பெறப்பட்டது'],
  ['It’s yours to enjoy.', 'இப்போது இது உங்கள் மகிழ்ச்சிக்காக.'],
  ['Test claim recorded', 'சோதனைப் பெறுதல் பதிவு செய்யப்பட்டது'],
  ['Redeem a harvest gift', 'அறுவடைப் பரிசைப் பெற்றுக்கொள்ளுங்கள்'],
  ['This code has already been claimed by another account.', 'இந்தக் குறியீட்டை வேறொரு கணக்கு ஏற்கெனவே பெற்றுவிட்டது.'],
  ['This gift has already been claimed. If it was you, find it in your portal.', 'இந்தப் பரிசு ஏற்கெனவே பெறப்பட்டது. நீங்கள்தான் பெற்றிருந்தால் உங்கள் கணக்கில் பாருங்கள்.'],
  ['The redemption window for this gift has closed.', 'இந்தப் பரிசைப் பெறுவதற்கான காலம் முடிந்துவிட்டது.'],
  ['The giver’s payment has not been confirmed yet. Please try again later.', 'வழங்குபவரின் கட்டணம் இன்னும் உறுதிப்படுத்தப்படவில்லை. பிறகு மீண்டும் முயற்சிக்கவும்.'],
  ['This gift is not available to claim.', 'இந்தப் பரிசைப் பெற முடியாது.'],
  ['Your benefit', 'உங்கள் பயன்'],
  ['This gift cannot be claimed.', 'இந்தப் பரிசைப் பெற முடியாது.'],
  ['Tree adoption', 'மரத் தத்தெடுப்பு'],
  ['Harvest gift', 'அறுவடைப் பரிசு'],
  ['Shared harvest gift', 'பகிரப்பட்ட அறுவடைப் பரிசு'],
  ['Is this certificate genuine?', 'இந்தச் சான்றிதழ் உண்மையானதா?'],
  ['Verified certificate', 'சரிபார்க்கப்பட்ட சான்றிதழ்'],
  ['Test certificate, not a real purchase', 'சோதனைச் சான்றிதழ்; உண்மையான வாங்குதல் அல்ல'],
  ['Not verifiable', 'சரிபார்க்க முடியவில்லை'],
  ['Tree code', 'மரக் குறியீடு'],
  ['This tree is not currently available.', 'இந்த மரம் தற்போது கிடைக்கவில்லை.'],
  ['The payment window took too long to load. Check your connection and try again.', 'கட்டணச் சாளரத்தை ஏற்ற அதிக நேரம் எடுத்தது. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.'],
  ['Payment window did not initialise. Please try again.', 'கட்டணச் சாளரத்தைத் தொடங்க முடியவில்லை. மீண்டும் முயற்சிக்கவும்.'],
  ['Your test payment', 'உங்கள் சோதனைக் கட்டணம்'],
  ['Your adoption', 'உங்கள் தத்தெடுப்பு'],
  ['Razorpay Test Mode checkout and confirmation. No real money is collected.', 'Razorpay சோதனை முறை கட்டணமும் உறுதிப்படுத்தலும். உண்மையான பணம் வசூலிக்கப்படாது.'],
  ['Reservation, payment and agreement.', 'முன்பதிவு, கட்டணம் மற்றும் ஒப்பந்தம்.'],
  ['Test payment not found.', 'சோதனைக் கட்டணம் கிடைக்கவில்லை.'],
  ['Reservation not found.', 'முன்பதிவு கிடைக்கவில்லை.'],
  ['My adoptions', 'என் தத்தெடுப்புகள்'],
  ['Live payment keys cannot be used for this test checkout.', 'நேரடி கட்டண விசைகளை இந்தச் சோதனை கட்டணத்திற்கு பயன்படுத்த முடியாது.'],
  ['We could not reach our server to confirm the payment. Check status instead of paying again.', 'கட்டணத்தை உறுதிப்படுத்த எங்கள் சேவையகத்தை அணுக முடியவில்லை. மீண்டும் செலுத்தாமல் நிலையைச் சரிபார்க்கவும்.'],
  ['Test payment window closed. You can reopen this checkout before it expires.', 'சோதனைக் கட்டணச் சாளரம் மூடப்பட்டது. காலாவதியாகும் முன் மீண்டும் திறக்கலாம்.'],
  ['Payment window closed. Your reservation is still held; you can try again before it expires.', 'கட்டணச் சாளரம் மூடப்பட்டது. முன்பதிவு இன்னும் உள்ளது; காலாவதியாகும் முன் மீண்டும் முயற்சிக்கலாம்.'],
  ['You can retry this test checkout.', 'இந்தச் சோதனைக் கட்டணத்தை மீண்டும் முயற்சிக்கலாம்.'],
  ['Your reservation is still held.', 'உங்கள் முன்பதிவு இன்னும் உள்ளது.'],
  ['Payment ID', 'கட்டண எண்'],
  ['Test payment successful', 'சோதனைக் கட்டணம் வெற்றியடைந்தது'],
  ['Test payment confirmation', 'சோதனைக் கட்டண உறுதிப்படுத்தல்'],
  ['Test checkout details', 'சோதனை கட்டண விவரங்கள்'],
  ['Print confirmation', 'உறுதிப்படுத்தலை அச்சிடுங்கள்'],
  ['Print receipt', 'ரசீதை அச்சிடுங்கள்'],
  ['Download accepted agreement', 'ஏற்றுக்கொண்ட ஒப்பந்தத்தைப் பதிவிறக்குங்கள்'],
  ['Test checkout', 'சோதனை கட்டணம்'],
  ['This test payment needs a status check. No real money was collected and no adoption was created.', 'இந்தச் சோதனைக் கட்டணத்தின் நிலையைச் சரிபார்க்க வேண்டும். உண்மையான பணம் வசூலிக்கப்படவில்லை; தத்தெடுப்பும் உருவாக்கப்படவில்லை.'],
  ['Money may have reached us, but this adoption needs a manual check before it activates. It is not marked failed or unpaid.', 'பணம் எங்களை வந்தடைந்திருக்கலாம். தத்தெடுப்பு செயல்படுவதற்கு முன் கைமுறைச் சரிபார்ப்பு தேவை. இது தோல்வி அல்லது செலுத்தப்படாதது என்று குறிக்கப்படவில்லை.'],
  ['Test checkout expired', 'சோதனை கட்டணம் காலாவதியானது'],
  ['Reservation expired', 'முன்பதிவு காலாவதியானது'],
  ['Start a new test checkout from the tree. No tree allocation was held.', 'மரப் பக்கத்திலிருந்து புதிய சோதனைக் கட்டணத்தைத் தொடங்குங்கள். எந்த மரமும் முன்பதிவு செய்யப்படவில்லை.'],
  ['This hold has ended and can no longer be paid. Start again from the tree if it is still available.', 'இந்த முன்பதிவு முடிந்துவிட்டது; இனி கட்டணம் செலுத்த முடியாது. மரம் இன்னும் கிடைத்தால் அதன் பக்கத்திலிருந்து மீண்டும் தொடங்குங்கள்.'],
  ['Checkout expires in', 'கட்டணம் செலுத்தும் நேரம் முடிவதற்கு'],
  ['Sign in', 'உள்நுழைக'],
  ['Sign in to Pick My Tree with your mobile number and a one-time code.', 'மொபைல் எண் மற்றும் ஒருமுறை கடவுக்குறியீட்டைப் பயன்படுத்தி Pick My Tree-இல் உள்நுழையுங்கள்.'],
  ['Please verify your mobile number to continue.', 'தொடர உங்கள் மொபைல் எண்ணைச் சரிபார்க்கவும்.'],
  ['Sign-in did not complete. Please try again or contact support.', 'உள்நுழைவு முடியவில்லை. மீண்டும் முயற்சிக்கவும் அல்லது ஆதரவைத் தொடர்புகொள்ளவும்.'],
  ['Open my portal', 'என் கணக்கைத் திறக்கவும்'],
  ['Your gift code stays safe in this tab while you verify.', 'சரிபார்க்கும் வரை உங்கள் பரிசுக் குறியீடு இந்தத் தாவலில் பாதுகாப்பாக இருக்கும்.'],
  ['Secure verification opens in a new tab.', 'பாதுகாப்பான சரிபார்ப்பு புதிய தாவலில் திறக்கும்.'],
  ['Checking secure sign-in…', 'பாதுகாப்பான உள்நுழைவைச் சரிபார்க்கிறது…'],
  ['We could not check sign-in availability. Please reload this page.', 'உள்நுழைவு வசதியைச் சரிபார்க்க முடியவில்லை. இந்தப் பக்கத்தை மீண்டும் ஏற்றவும்.'],
  ['Mobile sign-in needs provider configuration. Please contact support.', 'மொபைல் உள்நுழைவுக்கு சேவை அமைப்பு தேவை. ஆதரவைத் தொடர்புகொள்ளுங்கள்.'],
  ['Page not found', 'பக்கம் கிடைக்கவில்லை'],
  ['This path does not lead to a Pick My Tree page.', 'இந்த இணைப்பு Pick My Tree பக்கத்திற்குச் செல்லவில்லை.'],
] as [string, string][]));

Object.assign(TAMIL, Object.fromEntries([
  ['Choose a tree, discover its growing season and select the harvest scheme that suits you.', 'மரத்தைத் தேர்ந்தெடுத்து, அதன் வளரும் பருவத்தை அறிந்து, உங்களுக்கு ஏற்ற அறுவடைத் திட்டத்தைத் தேர்ந்தெடுங்கள்.'],
  ['Get to know the orchard, its growing region and the trees that make every harvest different.', 'இந்தத் தோட்டம் அமைந்துள்ள பகுதியையும், ஒவ்வொரு அறுவடையையும் தனித்துவப்படுத்தும் மரங்களையும் அறிந்துகொள்ளுங்கள்.'],
  ['Zones, rows and blocks, with protected GPS that is never published exactly.', 'மண்டலங்கள், வரிசைகள், தொகுதிகளாகத் தோட்டம் அமைக்கப்பட்டுள்ளது. துல்லியமான GPS இருப்பிடம் பாதுகாப்புக்காக வெளியிடப்படாது.'],
  ['Expired or recalled product batches are blocked from use.', 'காலாவதியான அல்லது திரும்பப் பெறப்பட்ட தயாரிப்புத் தொகுதிகள் பயன்படுத்தப்படாமல் தடுக்கப்படும்.'],
  ['Explore our orchard profiles in the Madurai–Dindigul belt of Tamil Nadu. Each listed tree identifies its farm and growing region.', 'தமிழ்நாட்டின் மதுரை–திண்டுக்கல் பகுதியில் உள்ள தோட்ட விவரங்களைப் பாருங்கள். பட்டியலிடப்பட்ட ஒவ்வொரு மரத்திற்கும் அதன் பண்ணையும் வளரும் பகுதியும் குறிப்பிடப்படும்.'],
  ['Verify', 'சரிபார்க்கவும்'],
  ['Something went wrong.', 'ஏதோ தவறு ஏற்பட்டது. மீண்டும் முயற்சிக்கவும்.'],
  ['The crown of the Madurai–Dindigul belt. Long-lived, generous in a good season, honest about a poor one.', 'மதுரை–திண்டுக்கல் பகுதியின் முக்கியப் பழமரம். நீண்டகாலம் பலன் தரும்; நல்ல பருவத்தில் அதிக மகசூல், குறைந்த பருவத்தில் அதற்கேற்ற மகசூல்.'],
  ['Typical season: April to June', 'வழக்கமான அறுவடைக் காலம்: ஏப்ரல் முதல் ஜூன் வரை'],
  ['Quick to fruit, often twice a year. A tree that rewards attention with a steady rhythm of harvests.', 'விரைவில் காய்க்கத் தொடங்கும்; ஆண்டுக்கு இருமுறை அறுவடை கிடைக்கலாம். தொடர்ந்து கவனித்துப் பராமரித்தால் சீரான மகசூல் தரும்.'],
  ['Often two flushes a year', 'ஆண்டுக்கு இரண்டு அறுவடைக் காலங்கள் இருக்கலாம்'],
  ['The patient palm. Bunches mature through the year, counted nut by nut rather than kilogram by kilogram.', 'தென்னை ஆண்டு முழுவதும் குலை தரும். தேங்காய்கள் கிலோ கணக்கில் அல்ல, ஒவ்வொன்றாக எண்ணிப் பதிவு செய்யப்படும்.'],
  ['Harvests through the year', 'ஆண்டு முழுவதும் அறுவடை'],
  ['Mango', 'மா'],
  ['Guava', 'கொய்யா'],
  ['Coconut', 'தென்னை'],
  ['MANGO', 'மா'],
  ['GUAVA', 'கொய்யா'],
  ['COCONUT', 'தென்னை'],
  ['listed', 'பட்டியலில் உள்ளது'],
  ['LISTED', 'பட்டியலில் உள்ளது'],
  ['Dindigul', 'திண்டுக்கல்'],
  ['Madurai', 'மதுரை'],
  ['Tamil Nadu', 'தமிழ்நாடு'],
  ['Block A', 'தொகுதி A'],
  ['Block B', 'தொகுதி B'],
  ['Block C', 'தொகுதி C'],
  ['Explore mango, guava and coconut varieties across the orchard’s growing blocks. Find each tree by its individual code and discover its harvest options.', 'தோட்டத்தின் பல்வேறு பகுதிகளில் உள்ள மா, கொய்யா, தென்னை வகைகளைப் பாருங்கள். ஒவ்வொரு மரத்தையும் அதன் தனிக் குறியீட்டால் கண்டறிந்து, அதற்கான அறுவடைத் திட்டங்களை அறியுங்கள்.'],
  ['Authority', 'உரிமை ஆவணங்கள்'],
  ['Mapping', 'தோட்ட வரைபடம்'],
  ['People', 'பண்ணைக் குழு'],
  ['Named farm manager, emergency contacts and a scoped field team.', 'பண்ணை மேலாளர், அவசரத் தொடர்புகள், பொறுப்புகள் வரையறுக்கப்பட்ட களப் பணியாளர்கள்.'],
  ['Adopt a tree. Get to know its farm, follow its seasons, and share in its harvest.', 'ஒரு மரத்தைத் தத்தெடுங்கள். அது வளரும் பண்ணையை அறிந்து, அதன் பருவத்தைப் பின்தொடர்ந்து, அறுவடையில் உங்கள் பங்கைப் பெறுங்கள்.'],
  ['One tree. A closer connection to your harvest.', 'ஒரு மரம். உங்கள் அறுவடையுடன் இன்னும் நெருக்கமான உறவு.'],
  ['How tree adoption works', 'மரத் தத்தெடுப்பு எப்படி நடைபெறும்'],
  ['Choose a tree, compare its harvest schemes and follow each step through harvest.', 'ஒரு மரத்தைத் தேர்ந்தெடுத்து, அதன் அறுவடைத் திட்டங்களை ஒப்பிட்டு, அறுவடை வரை ஒவ்வொரு படியையும் பின்தொடருங்கள்.'],
  ['Explore our farms', 'எங்கள் பண்ணைகளைப் பாருங்கள்'],
  ['See farm regions, listed trees and orchard details.', 'பண்ணைப் பகுதிகள், பட்டியலிடப்பட்ட மரங்கள், தோட்ட விவரங்களைப் பாருங்கள்.'],
  ['What your Passport records', 'உங்கள் மரப் பதிவில் என்ன இருக்கும்'],
  ['A private record of tree identity, inspections, care and reviewed field updates.', 'மரத்தின் அடையாளம், ஆய்வுகள், பராமரிப்பு, சரிபார்க்கப்பட்ட களப் புதுப்பிப்புகள் அடங்கிய தனிப்பட்ட பதிவு.'],
  ['What we verify and report', 'நாங்கள் சரிபார்த்து அறிக்கையிடுவது'],
  ['See what we measure, what remains uncertain and what we do not promise.', 'நாங்கள் அளந்து பதிவு செய்வது, உறுதி செய்ய முடியாதவை, உத்தரவாதம் அளிக்காதவை ஆகியவற்றைப் பாருங்கள்.'],
  ['Tree growing guides', 'மர வளர்ப்பு வழிகாட்டிகள்'],
  ['Plain-language notes on growing seasons, tree care and harvest.', 'வளரும் பருவங்கள், மரப் பராமரிப்பு, அறுவடை பற்றிய எளிய குறிப்புகள்.'],
  ['Optional care', 'விருப்பத் தேர்வு பராமரிப்பு'],
  ['Additional tree care', 'கூடுதல் மரப் பராமரிப்பு'],
  ['Optional, itemised recommendations from a qualified agronomist. Core care is included; you can decline any extra.', 'தகுதியான வேளாண் நிபுணரின் விருப்ப, செலவு விவரங்களுடன் கூடிய பரிந்துரைகள். அடிப்படைப் பராமரிப்பு சேர்க்கப்பட்டுள்ளது; கூடுதல் பராமரிப்பை மறுக்கலாம்.'],
  ['Personal and wedding gifts', 'தனிப்பட்ட மற்றும் திருமணப் பரிசுகள்'],
  ['Give a tree adoption', 'மரத் தத்தெடுப்பைப் பரிசளியுங்கள்'],
  ['Tell us the occasion. Our team will confirm availability and gift options before taking an order.', 'நிகழ்வைப் பற்றி எங்களிடம் கூறுங்கள். ஆர்டர் பெறுவதற்கு முன் கிடைக்கும் வாய்ப்பையும் பரிசு விருப்பங்களையும் எங்கள் குழு உறுதிசெய்யும்.'],
  ['Corporate gifts', 'நிறுவனப் பரிசுகள்'],
  ['Tree gifts for teams', 'குழுக்களுக்கான மரப் பரிசுகள்'],
  ['Bulk adoptions with recipient pages, co-branded certificates and itemised quotes.', 'பெறுநர் பக்கங்கள், இணை-பிராண்ட் சான்றிதழ்கள், செலவு விவரங்களுடன் கூடிய விலைமதிப்பீடு உட்பட மொத்தத் தத்தெடுப்புகள்.'],
  ['Common questions', 'பொதுவான கேள்விகள்'],
  ['Answers about tree adoption, schemes, harvest and payments.', 'மரத் தத்தெடுப்பு, திட்டங்கள், அறுவடை, கட்டணம் பற்றிய பதில்கள்.'],
  ['Contact our team', 'எங்கள் குழுவைத் தொடர்புகொள்ளுங்கள்'],
  ['Ask about trees, adoption, gifts or farm visits. We reply in English or Tamil.', 'மரங்கள், தத்தெடுப்பு, பரிசுகள் அல்லது பண்ணைப் பார்வை பற்றி கேளுங்கள். ஆங்கிலம் அல்லது தமிழில் பதிலளிப்போம்.'],
  ['Choose a plan', 'திட்டத்தைத் தேர்ந்தெடுங்கள்'],
  ['Plans from', 'திட்டக் கட்டணம் தொடக்கம்'],
  ['one-time fee', 'ஒருமுறை கட்டணம்'],
  ['View plans', 'திட்டங்களைப் பாருங்கள்'],
  ['Compare the one-time fee, harvest and options before continuing.', 'தொடர்வதற்கு முன் ஒருமுறை கட்டணம், அறுவடைப் பங்கு, விருப்பங்களை ஒப்பிடுங்கள்.'],
  ['Test checkout is available.', 'சோதனைச் செலுத்தல் கிடைக்கிறது.'],
  ['No real money is collected and no adoption is created.', 'உண்மையான பணம் வசூலிக்கப்படாது; தத்தெடுப்பும் உருவாகாது.'],
  ['Online adoption is available.', 'ஆன்லைனில் தத்தெடுக்கலாம்.'],
  ['Choose a plan to review your total and continue.', 'மொத்தத் தொகையைப் பார்த்துத் தொடர ஒரு திட்டத்தைத் தேர்ந்தெடுங்கள்.'],
  ['Online checkout is not available for this tree yet.', 'இந்த மரத்திற்கு ஆன்லைன் கட்டணம் தற்போது கிடைக்கவில்லை.'],
  ['Compare the plans below or', 'கீழே உள்ள திட்டங்களை ஒப்பிடுங்கள் அல்லது'],
  ['ask us about this tree', 'இந்த மரத்தைப் பற்றி எங்களிடம் கேளுங்கள்'],
  ['These plans are assigned to other trees. Each card shows which tree you can choose.', 'இந்தத் திட்டங்கள் வேறு மரங்களுக்கு ஒதுக்கப்பட்டுள்ளன. ஒவ்வொரு அட்டையிலும் தேர்வு செய்யக்கூடிய மரம் காட்டப்படும்.'],
  ['One-time fee', 'ஒருமுறை கட்டணம்'],
  ['Your harvest', 'உங்கள் அறுவடை'],
  ['Receive your harvest', 'அறுவடையைப் பெறும் முறை'],
  ['Review exclusions and terms', 'விதிவிலக்குகள், விதிமுறைகளைப் பாருங்கள்'],
  ['Continue to checkout', 'கட்டணத்திற்குத் தொடருங்கள்'],
  ['Choose tree:', 'மரத்தைத் தேர்ந்தெடுங்கள்:'],
  ['Swipe to compare plans', 'திட்டங்களை ஒப்பிடப் பக்கவாட்டில் நகர்த்துங்கள்'],
  ['Choose your tree', 'மரத்தைத் தேர்ந்தெடுங்கள்'],
  ['Browse by fruit, variety or farm.', 'பழம், வகை அல்லது பண்ணை அடிப்படையில் மரங்களைப் பாருங்கள்.'],
  ['Print', 'அச்சிடுங்கள்'],
  ['Your Tree. Your Harvest. Your Nature.', 'உங்கள் மரம். அதன் அறுவடை. இயற்கை நெருக்கம்.'],
  ['6 trees listed · 1 farm', '6 மரங்கள் பட்டியலில் உள்ளன · 1 பண்ணை'],
] as [string, string][]));

const ENGLISH: Record<string, string> = Object.fromEntries(
  Object.entries(TAMIL)
    .sort(([left], [right]) => {
      const isUppercase = (value: string) => /[A-Z]/.test(value) && value === value.toUpperCase();
      return Number(isUppercase(right)) - Number(isUppercase(left));
    })
    .map(([english, tamil]) => [tamil, english]),
);

function normalized(text: string) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&rsquo;/g, '’')
    .replace(/&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasTamilCopy(value: string) {
  return Object.hasOwn(TAMIL, normalized(value));
}

export function translatePublicCopy(value: string, locale: SiteLocale): string {
  const key = normalized(value);
  const translation = locale === 'ta'
    ? TAMIL[key] ?? key
    : ENGLISH[key] ?? key;
  if (locale === 'en' && ENGLISH[key]) {
    return value.replace(value.trim(), translation);
  }
  if (locale === 'ta' && translation !== key) {
    return value.replace(value.trim(), translation);
  }
  return value;
}

type SiteLanguageValue = {
  locale: SiteLocale;
  setLocale: (locale: SiteLocale) => void;
  t: (english: string) => string;
};

const SiteLanguageContext = createContext<SiteLanguageValue | null>(null);

function readSavedLocale(): SiteLocale {
  if (typeof window === 'undefined') return 'en';
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'ta' ? 'ta' : 'en';
  } catch {
    return 'en';
  }
}

const skipSelector = 'script,style,textarea,code,pre,[contenteditable="true"],[data-site-language-skip]';
const translatableAttributes = ['placeholder', 'aria-label', 'title', 'alt'];
const metadataSelector = 'meta[name="description"],meta[property="og:title"],meta[property="og:description"]';

function publicDisplayValue(value: string, locale: SiteLocale) {
  const raw = value.trim();
  if (raw.toLowerCase() === 'undefined') {
    return value.replace(raw, '—');
  }
  return translatePublicCopy(value, locale);
}

function updateTextNode(node: Text, locale: SiteLocale) {
  if (!node.parentElement || node.parentElement.closest(skipSelector)) return;
  const translated = publicDisplayValue(node.data, locale);
  if (translated !== node.data) node.data = translated;
}

function updateElement(element: Element, locale: SiteLocale, onlyAttribute?: string | null) {
  if (element.closest(skipSelector)) return;
  const attributes = element instanceof HTMLMetaElement
    ? ['content']
    : onlyAttribute ? [onlyAttribute] : translatableAttributes;
  for (const attribute of attributes) {
    const value = element.getAttribute(attribute);
    if (!value) continue;
    const translated = publicDisplayValue(value, locale);
    if (translated !== value) element.setAttribute(attribute, translated);
  }
}

function updateText(root: ParentNode, locale: SiteLocale) {
  const ownerDocument = root instanceof Document ? root : root.ownerDocument;
  if (!ownerDocument) return;
  const walker = ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let current = walker.nextNode();
  while (current) {
    updateTextNode(current as Text, locale);
    current = walker.nextNode();
  }

  if (root instanceof Element || root instanceof Document) {
    const selector = `input[placeholder],textarea[placeholder],[aria-label],[title],img[alt],${metadataSelector}`;
    const elements = [
      ...(root instanceof Element && root.matches(selector) ? [root] : []),
      ...Array.from(root.querySelectorAll(selector)),
    ];
    for (const element of elements) updateElement(element, locale);
  }
}

function updateAddedNode(node: Node, locale: SiteLocale) {
  if (node.nodeType === Node.TEXT_NODE) {
    updateTextNode(node as Text, locale);
  } else if (node instanceof Element || node instanceof DocumentFragment) {
    updateText(node, locale);
  }
}

export function SiteLanguageProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<SiteLocale>(readSavedLocale);

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // Keep language switching available when browser storage is disabled.
    }

  }, [locale]);

  const value: SiteLanguageValue = {
    locale,
    setLocale,
    t: (english) => translatePublicCopy(english, locale),
  };
  return <SiteLanguageContext.Provider value={value}>{children}</SiteLanguageContext.Provider>;
}

export function PublicLanguageArea({ children }: { children: ReactNode }) {
  const { locale } = useSiteLanguage();
  useLayoutEffect(() => {
    updateText(document.body, locale);
    updateText(document.head, locale);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'characterData' && record.target instanceof Text) {
          updateTextNode(record.target, locale);
        } else if (record.type === 'attributes' && record.target instanceof Element) {
          updateElement(record.target, locale, record.attributeName);
        } else if (record.type === 'childList') {
          for (const node of record.addedNodes) updateAddedNode(node, locale);
        }
      }
    });
    observer.observe(document.body, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['placeholder', 'aria-label', 'title', 'alt'] });
    observer.observe(document.head, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['content'] });
    return () => observer.disconnect();
  }, [locale]);
  return <>{children}</>;
}

export function useSiteLanguage() {
  const value = useContext(SiteLanguageContext);
  if (!value) throw new Error('useSiteLanguage must be used inside SiteLanguageProvider.');
  return value;
}

export function LanguageToggle({ className = '' }: { className?: string }) {
  const { locale, setLocale, t } = useSiteLanguage();
  return (
    <div role="group" aria-label={t('Choose language')} className={`inline-flex shrink-0 items-center rounded-full border border-border bg-card p-1 shadow-sm ${className}`} data-testid="language-toggle">
      <button
        type="button"
        aria-label={t('Switch to English')}
        aria-pressed={locale === 'en'}
        onClick={() => setLocale('en')}
        className={`rounded-full px-2.5 py-1.5 text-xs font-semibold transition-colors sm:px-3 ${locale === 'en' ? 'bg-emerald text-ivory' : 'text-emerald hover:bg-secondary'}`}
        data-testid="button-language-en"
      >
        <span className="sm:hidden">EN</span><span className="hidden sm:inline">English</span>
      </button>
      <button
        type="button"
        aria-label={t('Switch to Tamil')}
        aria-pressed={locale === 'ta'}
        onClick={() => setLocale('ta')}
        className={`rounded-full px-2.5 py-1.5 text-xs font-semibold transition-colors sm:px-3 ${locale === 'ta' ? 'bg-emerald text-ivory' : 'text-emerald hover:bg-secondary'}`}
        data-testid="button-language-ta"
      >
        தமிழ்
      </button>
    </div>
  );
}
