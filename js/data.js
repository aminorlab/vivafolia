/* Vivafolia v1 sample data. Every listing is gathered from public sources; dates and "checked" values must be re-verified before launch. */
window.VIVAFOLIA_DATA = {
  "countries": [
    {
      "id": "sg",
      "name": "Singapore",
      "region": "Southeast Asia",
      "image": "",
      "tz": "Asia/Singapore",
      "intro": "Small, packed and multicultural: light-ups, religious festivals and arts weeks all year."
    },
    {
      "id": "my",
      "name": "Malaysia",
      "region": "Southeast Asia",
      "image": "",
      "tz": "Asia/Kuala_Lumpur",
      "intro": "Temple festivals, harvest celebrations and Borneo culture across the peninsula and Sarawak."
    },
    {
      "id": "th",
      "name": "Thailand",
      "region": "Southeast Asia",
      "image": "assets/img/thailand.jpg",
      "tz": "Asia/Bangkok",
      "intro": "Water fights, lanterns and flower parades, especially around Chiang Mai."
    },
    {
      "id": "kr",
      "name": "South Korea",
      "region": "East Asia",
      "image": "",
      "tz": "Asia/Seoul",
      "intro": "Lantern streams, winter ice festivals and lively street celebrations."
    },
    {
      "id": "jp",
      "name": "Japan",
      "region": "East Asia",
      "image": "assets/img/japan.jpg",
      "tz": "Asia/Tokyo",
      "intro": "Snow sculptures, summer matsuri and lit-up winter towns."
    }
  ],
  "categories": {
    "lights": {
      "label": "Lights",
      "bg": "#244B50",
      "ink": "#FFFFFF",
      "svg": "<path d=\"M4 14 Q24 30 44 14\" fill=\"none\" stroke=\"#3E6B70\" stroke-width=\"1.6\"></path><g fill=\"#F3BA96\"><circle cx=\"11\" cy=\"21\" r=\"3.2\"></circle><circle cx=\"20\" cy=\"25\" r=\"3.2\"></circle><circle cx=\"29\" cy=\"25\" r=\"3.2\"></circle><circle cx=\"38\" cy=\"21\" r=\"3.2\"></circle></g><path d=\"M4 30 Q24 46 44 30\" fill=\"none\" stroke=\"#3E6B70\" stroke-width=\"1.6\"></path><g fill=\"#F6CDB2\"><circle cx=\"15\" cy=\"39\" r=\"2.6\"></circle><circle cx=\"33\" cy=\"39\" r=\"2.6\"></circle></g>"
    },
    "street": {
      "label": "Street",
      "bg": "#D95D45",
      "ink": "#FFFFFF",
      "svg": "<path d=\"M2 10 Q24 22 46 10\" fill=\"none\" stroke=\"#F8EBDD\" stroke-width=\"1.6\"></path><g fill=\"#F8EBDD\"><path d=\"M8 13l4 12 4-11z\"></path><path d=\"M20 16l4 12 4-12z\"></path><path d=\"M32 14l4 11 4-12z\"></path></g><g fill=\"#F3BA96\"><circle cx=\"12\" cy=\"38\" r=\"2\"></circle><circle cx=\"26\" cy=\"42\" r=\"2\"></circle><circle cx=\"38\" cy=\"36\" r=\"2\"></circle></g>"
    },
    "heritage": {
      "label": "Heritage",
      "bg": "#F8EBDD",
      "ink": "#244B50",
      "svg": "<path d=\"M24 3v5\" stroke=\"#D95D45\" stroke-width=\"2\" stroke-linecap=\"round\"></path><path d=\"M9 17 Q24 6 39 17Z\" fill=\"#D95D45\"></path><rect x=\"15\" y=\"17\" width=\"18\" height=\"7\" fill=\"#E98243\"></rect><path d=\"M5 29 Q24 18 43 29Z\" fill=\"#D95D45\"></path><rect x=\"11\" y=\"29\" width=\"26\" height=\"11\" fill=\"#E98243\"></rect><rect x=\"21\" y=\"32\" width=\"6\" height=\"8\" rx=\"3\" fill=\"#244B50\"></rect><rect x=\"4\" y=\"40\" width=\"40\" height=\"3\" rx=\"1.5\" fill=\"#244B50\"></rect>"
    },
    "cultural": {
      "label": "Cultural",
      "bg": "#286C70",
      "ink": "#FFFFFF",
      "svg": "<rect x=\"12\" y=\"14\" width=\"24\" height=\"24\" rx=\"4\" fill=\"#F3BA96\"></rect><path d=\"M12 22h24M12 30h24\" stroke=\"#D95D45\" stroke-width=\"2\"></path><path d=\"M18 14l6 8 6-8M18 38l6-8 6 8\" fill=\"none\" stroke=\"#244B50\" stroke-width=\"1.6\"></path><path d=\"M8 8l8 6M40 8l-8 6\" stroke=\"#F8EBDD\" stroke-width=\"2.5\" stroke-linecap=\"round\"></path>"
    },
    "music": {
      "label": "Music",
      "bg": "#E98243",
      "ink": "#FFFFFF",
      "svg": "<g fill=\"#F8EBDD\"><circle cx=\"15\" cy=\"34\" r=\"5\"></circle><circle cx=\"33\" cy=\"30\" r=\"5\"></circle></g><path d=\"M20 34V12l18-4v22\" fill=\"none\" stroke=\"#F8EBDD\" stroke-width=\"3\"></path><path d=\"M20 17l18-4\" stroke=\"#F8EBDD\" stroke-width=\"3\"></path>"
    },
    "fire": {
      "label": "Fire",
      "bg": "#1B3A3E",
      "ink": "#FFFFFF",
      "svg": "<path d=\"M24 5c8 9 12 16 12 24a12 12 0 0 1-24 0c0-6 3-10 7-14 0 5 2 8 5 9-2-6 0-12 0-19z\" fill=\"#E98243\"></path><path d=\"M24 23c4 5 6 8 6 12a6 6 0 0 1-12 0c0-4 2-7 6-12z\" fill=\"#F3BA96\"></path><g fill=\"#D95D45\"><circle cx=\"10\" cy=\"12\" r=\"1.8\"></circle><circle cx=\"39\" cy=\"9\" r=\"1.8\"></circle><circle cx=\"41\" cy=\"22\" r=\"1.3\"></circle><circle cx=\"7\" cy=\"26\" r=\"1.3\"></circle></g>"
    },
    "food": {
      "label": "Food",
      "bg": "#F3BA96",
      "ink": "#244B50",
      "svg": "<g fill=\"none\" stroke=\"#FFFEFC\" stroke-width=\"2.2\" stroke-linecap=\"round\"><path d=\"M15 6c-3 3 3 5 0 9\"></path><path d=\"M23 4c-3 3 3 5 0 9\"></path></g><path d=\"M34 4 L29 21 M41 6 L33 21\" stroke=\"#244B50\" stroke-width=\"2.2\" stroke-linecap=\"round\"></path><path d=\"M5 21h38c0 10-8 18-19 18S5 31 5 21z\" fill=\"#D95D45\"></path><path d=\"M9 27h30\" stroke=\"#E98243\" stroke-width=\"2\"></path><rect x=\"16\" y=\"39\" width=\"16\" height=\"3\" rx=\"1.5\" fill=\"#244B50\"></rect>"
    },
    "seasonal": {
      "label": "Seasonal",
      "bg": "#D4E1E0",
      "ink": "#244B50",
      "svg": "<g fill=\"#D95D45\"><circle cx=\"14\" cy=\"9\" r=\"4\"></circle><circle cx=\"20\" cy=\"14\" r=\"4\"></circle><circle cx=\"18\" cy=\"21\" r=\"4\"></circle><circle cx=\"10\" cy=\"21\" r=\"4\"></circle><circle cx=\"8\" cy=\"14\" r=\"4\"></circle></g><circle cx=\"14\" cy=\"16\" r=\"3\" fill=\"#F3BA96\"></circle><g stroke=\"#286C70\" stroke-width=\"2\" stroke-linecap=\"round\"><path d=\"M36 15v18M27 24h18M29.6 17.6l12.8 12.8M42.4 17.6l-12.8 12.8\"></path></g><path d=\"M7 43c2-9 9-13 17-13-1 8-8 13-17 13z\" fill=\"#E98243\"></path><path d=\"M8 42l11-8\" stroke=\"#D4E1E0\" stroke-width=\"1.4\"></path>"
    }
  },
  "listings": [
    {
      "id": "christmas-on-a-great-street",
      "country": "sg",
      "sort": "20261117",
      "name": "Christmas on A Great Street",
      "line": "Orchard Road strung with lights for the holidays — best walked after dark.",
      "when": "17 Nov 2026 – 3 Jan 2027",
      "day": "17",
      "month": "Nov",
      "months": [
        "nov",
        "dec",
        "jan"
      ],
      "where": "Orchard Road",
      "city": "Singapore",
      "region": "",
      "cost": "Free",
      "kind": "Festival",
      "type": "Holiday light-up",
      "category": "lights",
      "partOf": "",
      "source": "christmas.orchardroad.org",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "area",
        "venue": "Orchard Road",
        "street": "",
        "postal": "",
        "locality": "Singapore",
        "area": ""
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Orchard%20Road%2C%20Singapore"
    },
    {
      "id": "christmas-wonderland",
      "country": "sg",
      "sort": "20261127",
      "name": "Christmas Wonderland",
      "line": "A festive fair under the Supertrees, with rides and light displays.",
      "when": "27 Nov 2026 – 3 Jan 2027",
      "day": "27",
      "month": "Nov",
      "months": [
        "nov",
        "dec",
        "jan"
      ],
      "where": "Gardens by the Bay",
      "city": "Singapore",
      "region": "",
      "cost": "Ticketed",
      "kind": "Event",
      "type": "Festive fair",
      "category": "seasonal",
      "partOf": "",
      "source": "gardensbythebay.com.sg",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "address",
        "venue": "Gardens by the Bay",
        "street": "18 Marina Gardens Drive",
        "postal": "018953",
        "locality": "Singapore",
        "area": ""
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Gardens%20by%20the%20Bay%2C%2018%20Marina%20Gardens%20Drive%2C%20018953%2C%20Singapore"
    },
    {
      "id": "gardens-a-glow",
      "country": "sg",
      "sort": "20261205",
      "name": "Gardens-A-Glow",
      "line": "The Botanic Gardens lit up for the year end. Go after sunset.",
      "when": "5 Dec 2026 – 3 Jan 2027",
      "day": "5",
      "month": "Dec",
      "months": [
        "dec",
        "jan"
      ],
      "where": "Singapore Botanic Gardens",
      "city": "Singapore",
      "region": "",
      "cost": "See official site",
      "kind": "Event",
      "type": "Light show",
      "category": "lights",
      "partOf": "",
      "source": "nparks.gov.sg",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "address",
        "venue": "Singapore Botanic Gardens",
        "street": "1 Cluny Road",
        "postal": "259569",
        "locality": "Singapore",
        "area": ""
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Singapore%20Botanic%20Gardens%2C%201%20Cluny%20Road%2C%20259569%2C%20Singapore"
    },
    {
      "id": "seoul-lantern-festival",
      "country": "kr",
      "sort": "20261211",
      "name": "Seoul Lantern Festival",
      "line": "Lantern installations glowing along the city’s central stream through winter.",
      "when": "11 Dec 2026 – 31 Jan 2027",
      "day": "11",
      "month": "Dec",
      "months": [
        "dec",
        "jan"
      ],
      "where": "Cheonggyecheon Stream, Seoul",
      "city": "Seoul",
      "region": "",
      "cost": "Free",
      "kind": "Festival",
      "type": "Lantern festival",
      "category": "lights",
      "partOf": "",
      "source": "visitkorea.or.kr",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "area",
        "venue": "Cheonggyecheon Stream",
        "street": "",
        "postal": "",
        "locality": "Seoul",
        "area": ""
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Cheonggyecheon%20Stream%2C%20Seoul%2C%20South%20Korea"
    },
    {
      "id": "great-christmas-eve-street-party",
      "country": "sg",
      "sort": "20261224",
      "name": "The Great Christmas Eve Street Party",
      "line": "Orchard Road closes to traffic for a night of live music.",
      "when": "Thu 24 Dec 2026 · 8 pm – 12:15 am (next day)",
      "day": "24",
      "month": "Dec",
      "months": [
        "dec"
      ],
      "where": "Orchard Road, ION to Ngee Ann City",
      "city": "Singapore",
      "region": "",
      "cost": "See official site",
      "kind": "Event",
      "type": "Street party",
      "category": "street",
      "partOf": "Christmas on A Great Street",
      "source": "christmas.orchardroad.org",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "area",
        "venue": "Orchard Road, ION to Ngee Ann City",
        "street": "",
        "postal": "",
        "locality": "Singapore",
        "area": ""
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Orchard%20Road%2C%20ION%20to%20Ngee%20Ann%20City%2C%20Singapore"
    },
    {
      "id": "hwacheon-sancheoneo-ice-festival",
      "country": "kr",
      "sort": "20270109",
      "name": "Hwacheon Sancheoneo Ice Festival",
      "line": "Ice fishing for mountain trout on a frozen stream, plus sledding and snow play.",
      "when": "9 – 31 Jan 2027",
      "day": "9",
      "month": "Jan",
      "months": [
        "jan"
      ],
      "where": "Hwacheoncheon Stream",
      "city": "Hwacheon",
      "region": "Gangwon",
      "cost": "See official site",
      "kind": "Festival",
      "type": "Winter festival",
      "category": "seasonal",
      "partOf": "",
      "source": "visitkorea.or.kr",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "area",
        "venue": "Hwacheoncheon Stream",
        "street": "",
        "postal": "",
        "locality": "Hwacheon",
        "area": "Gangwon"
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Hwacheoncheon%20Stream%2C%20Hwacheon%2C%20Gangwon%2C%20South%20Korea"
    },
    {
      "id": "light-to-night-singapore",
      "country": "sg",
      "sort": "20270115",
      "name": "Light to Night Singapore",
      "line": "Art and light installations across the Civic District’s museums and lawns.",
      "when": "15 – 31 Jan 2027",
      "day": "15",
      "month": "Jan",
      "months": [
        "jan"
      ],
      "where": "Civic District",
      "city": "Singapore",
      "region": "",
      "cost": "See official site",
      "kind": "Event",
      "type": "Art & light trail",
      "category": "lights",
      "partOf": "Singapore Art Week",
      "source": "artweek.sg",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "area",
        "venue": "Civic District",
        "street": "",
        "postal": "",
        "locality": "Singapore",
        "area": ""
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Civic%20District%2C%20Singapore"
    },
    {
      "id": "singapore-art-week",
      "country": "sg",
      "sort": "20270121",
      "name": "Singapore Art Week",
      "line": "Ten days of exhibitions, tours and late nights across the island.",
      "when": "21 – 31 Jan 2027",
      "day": "21",
      "month": "Jan",
      "months": [
        "jan"
      ],
      "where": "Across Singapore",
      "city": "",
      "region": "",
      "cost": "Many events free",
      "kind": "Festival",
      "type": "Art festival",
      "category": "cultural",
      "partOf": "",
      "source": "nac.gov.sg",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "country",
        "venue": "",
        "street": "",
        "postal": "",
        "locality": "",
        "area": ""
      },
      "map": ""
    },
    {
      "id": "thaipusam-singapore",
      "country": "sg",
      "sort": "20270122",
      "name": "Thaipusam",
      "line": "A devotional foot procession from Little India to Tank Road. Watch respectfully.",
      "when": "Fri 22 Jan 2027",
      "day": "22",
      "month": "Jan",
      "months": [
        "jan"
      ],
      "where": "Serangoon Road to Tank Road (usual route)",
      "city": "Singapore",
      "region": "",
      "cost": "Free",
      "kind": "Festival",
      "type": "Religious festival",
      "category": "heritage",
      "partOf": "",
      "source": "visitsingapore.com",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "area",
        "venue": "Serangoon Road to Tank Road (usual route)",
        "street": "",
        "postal": "",
        "locality": "Singapore",
        "area": ""
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Serangoon%20Road%20to%20Tank%20Road%20%28usual%20route%29%2C%20Singapore"
    },
    {
      "id": "thaipusam-batu-caves",
      "country": "my",
      "sort": "20270122",
      "name": "Thaipusam at Batu Caves",
      "line": "Devotees carry kavadi up the 272 steps to the cave temple. Arrive early.",
      "when": "Fri 22 Jan 2027",
      "day": "22",
      "month": "Jan",
      "months": [
        "jan"
      ],
      "where": "Batu Caves",
      "city": "Batu Caves",
      "region": "Selangor",
      "cost": "Free",
      "kind": "Festival",
      "type": "Religious festival",
      "category": "heritage",
      "partOf": "",
      "source": "malaysia.travel",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "address",
        "venue": "Batu Caves",
        "street": "",
        "postal": "",
        "locality": "Batu Caves",
        "area": "Selangor"
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Batu%20Caves%2C%20Selangor%2C%20Malaysia"
    },
    {
      "id": "art-sg",
      "country": "sg",
      "sort": "20270122",
      "name": "ART SG",
      "line": "Southeast Asia’s big contemporary art fair, at Marina Bay Sands.",
      "when": "22 – 24 Jan 2027",
      "day": "22",
      "month": "Jan",
      "months": [
        "jan"
      ],
      "where": "Sands Expo & Convention Centre, Marina Bay Sands",
      "city": "Singapore",
      "region": "",
      "cost": "Ticketed",
      "kind": "Event",
      "type": "Art fair",
      "category": "cultural",
      "partOf": "Singapore Art Week",
      "source": "artsg.com",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "address",
        "venue": "Sands Expo & Convention Centre, Marina Bay Sands",
        "street": "10 Bayfront Avenue",
        "postal": "018956",
        "locality": "Singapore",
        "area": ""
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Sands%20Expo%20%26%20Convention%20Centre%2C%20Marina%20Bay%20Sands%2C%2010%20Bayfront%20Avenue%2C%20018956%2C%20Singapore"
    },
    {
      "id": "sapporo-snow-festival",
      "country": "jp",
      "sort": "20270204",
      "name": "Sapporo Snow Festival",
      "line": "Giant snow sculptures down Odori Park, lit up in the evenings.",
      "when": "4 – 11 Feb 2027",
      "day": "4",
      "month": "Feb",
      "months": [
        "feb"
      ],
      "where": "Odori Park, Susukino & Tsudome, Sapporo",
      "city": "Sapporo",
      "region": "Hokkaido",
      "cost": "Free entry to main sites",
      "kind": "Festival",
      "type": "Winter festival",
      "category": "seasonal",
      "partOf": "",
      "source": "sapporo.travel",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "area",
        "venue": "Odori Park, Susukino & Tsudome",
        "street": "",
        "postal": "",
        "locality": "Sapporo",
        "area": "Hokkaido"
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Odori%20Park%2C%20Susukino%20%26%20Tsudome%2C%20Sapporo%2C%20Hokkaido%2C%20Japan"
    },
    {
      "id": "chiang-mai-flower-festival",
      "country": "th",
      "sort": "20270205",
      "name": "Chiang Mai Flower Festival",
      "line": "Flower-covered floats parade round the old city; gardens fill the park.",
      "when": "Expected 5 – 7 Feb 2027 · to be confirmed",
      "day": "5",
      "month": "Feb",
      "months": [
        "feb"
      ],
      "where": "Nong Buak Haad Park, Chiang Mai",
      "city": "Chiang Mai",
      "region": "Chiang Mai",
      "cost": "Free",
      "kind": "Festival",
      "type": "Flower festival",
      "category": "seasonal",
      "partOf": "",
      "source": "tourismthailand.org",
      "status": "expected",
      "checked": "2026-11-27",
      "address": {
        "scope": "address",
        "venue": "Nong Buak Haad Park",
        "street": "",
        "postal": "",
        "locality": "Chiang Mai",
        "area": "Chiang Mai"
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Nong%20Buak%20Haad%20Park%2C%20Chiang%20Mai%2C%20Thailand"
    },
    {
      "id": "otaru-snow-light-path",
      "country": "jp",
      "sort": "20270206",
      "name": "Otaru Snow Light Path",
      "line": "Candles and snow lanterns line the old canal town after dark.",
      "when": "6 – 13 Feb 2027",
      "day": "6",
      "month": "Feb",
      "months": [
        "feb"
      ],
      "where": "Otaru Canal and around town",
      "city": "Otaru",
      "region": "Hokkaido",
      "cost": "See official site",
      "kind": "Event",
      "type": "Light show",
      "category": "lights",
      "partOf": "",
      "source": "sapporo.travel",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "area",
        "venue": "Otaru Canal and around town",
        "street": "",
        "postal": "",
        "locality": "Otaru",
        "area": "Hokkaido"
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Otaru%20Canal%20and%20around%20town%2C%20Otaru%2C%20Hokkaido%2C%20Japan"
    },
    {
      "id": "symphony-in-the-gardens",
      "country": "sg",
      "sort": "20270220",
      "name": "Symphony in the Gardens",
      "line": "The Singapore Symphony Orchestra outdoors by the lake. Bring a picnic mat.",
      "when": "Sat 20 Feb 2027 · 6 pm",
      "day": "20",
      "month": "Feb",
      "months": [
        "feb"
      ],
      "where": "Symphony Stage, Singapore Botanic Gardens",
      "city": "Singapore",
      "region": "",
      "cost": "Free",
      "kind": "Event",
      "type": "Concert",
      "category": "music",
      "partOf": "",
      "source": "sso.org.sg",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "address",
        "venue": "Symphony Stage, Singapore Botanic Gardens",
        "street": "1 Cluny Road",
        "postal": "259569",
        "locality": "Singapore",
        "area": ""
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Symphony%20Stage%2C%20Singapore%20Botanic%20Gardens%2C%201%20Cluny%20Road%2C%20259569%2C%20Singapore"
    },
    {
      "id": "chingay-parade",
      "country": "sg",
      "sort": "20270299",
      "name": "Chingay Parade",
      "line": "Singapore’s big multicultural street parade, held around Chinese New Year.",
      "when": "Dates not announced yet · last edition 27–28 Feb 2026",
      "day": "",
      "month": "",
      "months": [
        "feb"
      ],
      "where": "Across Singapore",
      "city": "",
      "region": "",
      "cost": "Ticketed last year",
      "kind": "Festival",
      "type": "Street parade",
      "category": "street",
      "partOf": "",
      "source": "chingay.gov.sg",
      "status": "tba",
      "checked": "2026-11-27",
      "address": {
        "scope": "country",
        "venue": "",
        "street": "",
        "postal": "",
        "locality": "",
        "area": ""
      },
      "map": ""
    },
    {
      "id": "songkran-chiang-mai",
      "country": "th",
      "sort": "20270413",
      "name": "Songkran",
      "line": "Thai New Year: temple blessings in the morning, water fights by afternoon.",
      "when": "13 – 15 Apr 2027",
      "day": "13",
      "month": "Apr",
      "months": [
        "apr"
      ],
      "where": "Around the old city moat, Chiang Mai",
      "city": "Chiang Mai",
      "region": "Chiang Mai",
      "cost": "Free",
      "kind": "Festival",
      "type": "New Year festival",
      "category": "heritage",
      "partOf": "",
      "source": "tourismthailand.org",
      "status": "confirmed",
      "checked": "2026-11-27",
      "address": {
        "scope": "area",
        "venue": "Around the old city moat",
        "street": "",
        "postal": "",
        "locality": "Chiang Mai",
        "area": "Chiang Mai"
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Around%20the%20old%20city%20moat%2C%20Chiang%20Mai%2C%20Thailand"
    },
    {
      "id": "borneo-cultural-festival",
      "country": "my",
      "sort": "20270799",
      "name": "Borneo Cultural Festival",
      "line": "Food, music and dance from across Borneo in Sibu’s town square.",
      "when": "Usually July · 2027 dates not announced",
      "day": "",
      "month": "",
      "months": [
        "jul"
      ],
      "where": "Sibu Town Square",
      "city": "Sibu",
      "region": "Sarawak",
      "cost": "See official site",
      "kind": "Festival",
      "type": "Cultural festival",
      "category": "cultural",
      "partOf": "",
      "source": "smc.gov.my",
      "status": "tba",
      "checked": "2026-11-27",
      "address": {
        "scope": "address",
        "venue": "Sibu Town Square",
        "street": "",
        "postal": "",
        "locality": "Sibu",
        "area": "Sarawak"
      },
      "map": "https://www.google.com/maps/search/?api=1&query=Sibu%20Town%20Square%2C%20Sibu%2C%20Sarawak%2C%20Malaysia"
    }
  ]
};
