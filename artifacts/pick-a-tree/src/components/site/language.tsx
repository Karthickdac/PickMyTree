import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from 'react';

export type SiteLocale = 'en' | 'ta';

const STORAGE_KEY = 'pick-my-tree-site-language';

const TAMIL: Record<string, string> = {
  'Home': 'முகப்பு',
  'Trees': 'மரங்கள்',
  'Farms': 'பண்ணைகள்',
  'How it works': 'செயல்முறை',
  'Gifts': 'பரிசுகள்',
  'More': 'மேலும்',
  'Menu': 'பட்டியல்',
  'Choose language': 'மொழியைத் தேர்ந்தெடுக்கவும்',
  'Switch to English': 'ஆங்கிலத்திற்கு மாறவும்',
  'Switch to Tamil': 'தமிழுக்கு மாறவும்',
  'Sign in with mobile': 'மொபைல் எண்ணில் உள்நுழையவும்',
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
  'Verify a certificate': 'சான்றிதழைச் சரிபார்க்கவும்',
  'Farm owner sign-in': 'பண்ணை உரிமையாளர் உள்நுழைவு',
  'Talk to our team': 'எங்கள் குழுவுடன் பேசுங்கள்',
  'Farm management': 'பண்ணை நிர்வாகம்',
  'One tree. A closer connection to your harvest.': 'ஒரு மரம். உங்கள் அறுவடையுடன் நெருக்கமான உறவு.',
  'Harvest benefits, fulfilment and costs follow your selected scheme. Yields vary with the season.': 'அறுவடைப் பலன்கள், வழங்கும் முறை மற்றும் செலவுகள் நீங்கள் தேர்ந்தெடுக்கும் திட்டத்தைப் பொறுத்தது. பருவத்துக்கு ஏற்ப மகசூல் மாறும்.',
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
  'Ask us anything': 'எங்களிடம் கேளுங்கள்',
  'No plan is assigned to': 'இதற்குத் திட்டம் ஒதுக்கப்படவில்லை:',
  'Choose a plan to try the full checkout. No real money is collected and no adoption or tree reservation is created.': 'முழு கட்டண முறையை முயற்சிக்க ஒரு திட்டத்தைத் தேர்ந்தெடுங்கள். உண்மையான பணம் வசூலிக்கப்படாது; தத்தெடுப்போ மர முன்பதிவோ உருவாகாது.',
  'Razorpay Test Mode. No real money is collected. Use Razorpay’s test payment methods only.': 'Razorpay சோதனை முறை. உண்மையான பணம் வசூலிக்கப்படாது. Razorpay சோதனை கட்டண முறைகளை மட்டும் பயன்படுத்துங்கள்.',
  'If you already paid, it will be confirmed here automatically. Refresh status before paying again.': 'ஏற்கெனவே கட்டணம் செலுத்தியிருந்தால் இங்கே தானாக உறுதிப்படுத்தப்படும். மீண்டும் செலுத்தும் முன் நிலையைப் புதுப்பிக்கவும்.',
  'If you already completed payment, it will be confirmed here automatically. Check status before paying again.': 'கட்டணம் செலுத்தி முடித்திருந்தால் இங்கே தானாக உறுதிப்படுத்தப்படும். மீண்டும் செலுத்தும் முன் நிலையைச் சரிபார்க்கவும்.',
  'The server confirms the final total before payment. Recipients never pay anything.': 'கட்டணத்திற்கு முன் இறுதித் தொகையைச் சரிபார்க்கிறோம். பெறுபவர்கள் எதுவும் செலுத்துவதில்லை.',
  'Money may have reached us. Do not pay again: we are reconciling it with the payment provider. Quote': 'பணம் எங்களை வந்தடைந்திருக்கலாம். மீண்டும் செலுத்த வேண்டாம்; கட்டண வழங்குநருடன் சரிபார்க்கிறோம். குறிப்பு',
  'This hold ended without a confirmed payment. Nothing was charged for it.': 'உறுதிப்படுத்தப்பட்ட கட்டணம் இல்லாமல் இந்த முன்பதிவு முடிந்தது. இதற்காகப் பணம் வசூலிக்கப்படவில்லை.',
  'Some plan details could not be loaded.': 'சில திட்ட விவரங்களை ஏற்ற முடியவில்லை.',
  'Somewhere in the orchard, one tree is waiting for your name.': 'தோட்டத்தில் எங்கோ ஒரு மரம் உங்கள் பெயருக்காகக் காத்திருக்கிறது.',
};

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
  'Sign in with mobile': 'மொபைல் எண்ணில் உள்நுழையவும்',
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
  'Choose a named mango, guava or coconut tree on a Tamil Nadu farm, follow its season, and receive its harvest the way your plan describes.': 'தமிழ்நாட்டுப் பண்ணையில் பெயரிடப்பட்ட மா, கொய்யா அல்லது தென்னை மரத்தைத் தேர்ந்தெடுத்து, அதன் பருவத்தைப் பின்தொடர்ந்து, திட்டத்தில் கூறியபடி அறுவடையைப் பெறுங்கள்.',
  'Your mobile number. One OTP. You’re in.': 'உங்கள் மொபைல் எண். ஒரு OTP. உள்நுழையலாம்.',
} as Record<string, string>);

const ENGLISH: Record<string, string> = Object.fromEntries(
  Object.entries(TAMIL).map(([english, tamil]) => [tamil, english]),
);

function normalized(text: string) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&rsquo;/g, '’')
    .replace(/&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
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

function updateText(root: ParentNode, locale: SiteLocale) {
  const ownerDocument = root instanceof Document ? root : root.ownerDocument;
  if (!ownerDocument) return;
  const skipSelector = 'script,style,textarea,code,pre,[contenteditable="true"],[data-site-language-skip]';
  const walker = ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    const text = current as Text;
    if (text.parentElement && !text.parentElement.closest(skipSelector)) textNodes.push(text);
    current = walker.nextNode();
  }
  for (const text of textNodes) {
    const translated = translatePublicCopy(text.data, locale);
    if (translated !== text.data) text.data = translated;
  }

  if (root instanceof Element || root instanceof Document) {
    const selector = 'input[placeholder],textarea[placeholder],[aria-label],[title],img[alt],meta[name="description"],meta[property="og:title"],meta[property="og:description"]';
    const elements = [
      ...(root instanceof Element && root.matches(selector) ? [root] : []),
      ...Array.from(root.querySelectorAll(selector)),
    ];
    for (const element of elements) {
      if (element.closest(skipSelector)) continue;
      const attributes = element instanceof HTMLMetaElement ? ['content'] : ['placeholder', 'aria-label', 'title', 'alt'];
      for (const attribute of attributes) {
        const value = element.getAttribute(attribute);
        if (value) {
          const translated = translatePublicCopy(value, locale);
          if (translated !== value) element.setAttribute(attribute, translated);
        }
      }
    }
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
    const apply = () => {
      updateText(document.body, locale);
      updateText(document.head, locale);
    };
    apply();
    const observer = new MutationObserver(apply);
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
