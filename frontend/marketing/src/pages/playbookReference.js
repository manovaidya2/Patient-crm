// Platform guidance from the supplied Manovaidya Business OS Playbook. No sample activity or accounts.
export const platforms = {
  "all": "Every piece",
  "ig": "Instagram",
  "fb": "Facebook",
  "yt": "YouTube",
  "gbp": "Google Business",
  "web": "Website & blog",
  "wa": "WhatsApp",
  "meta": "Meta ads",
  "gads": "Google ads"
}

export const goals = {
  "ig": "Become the most trusted parent-education account for child neurodevelopment, and turn saves and DMs into consultation enquiries.",
  "fb": "Reach parents who live on Facebook (groups, events, longer posts) and feed the same enquiry flow as Instagram.",
  "yt": "Build the long-term trust engine: searchable answers to every parent question, with Dr. Garg as the face. Also the strongest asset for Google visibility.",
  "wa": "Own the audience: broadcast channel for trust content, and automated nurture sequences so no enquiry goes cold.",
  "gbp": "Win \"near me\" searches in Noida and build local trust with reviews, photos and posts.",
  "web": "Make manovaidya.org found, trusted and convertible: fix indexing, publish steadily, and add city and condition pages.",
  "meta": "Steady, high-quality leads every day within a cost-per-qualified-lead target, without depending on a single campaign.",
  "gads": "Capture people who are already searching for help (\"autism treatment in Noida\") and diversify away from Meta.",
  "rep": "Turn happy families into visible proof across Google, Practo, Justdial and our own website, with consent."
}

export const team = [
  "writer",
  "head",
  "med",
  "video",
  "editor",
  "social",
  "seo",
  "perf"
]

export const stages = {
  "plan": [
    "Strategy",
    "head"
  ],
  "kw": [
    "Keywords & SEO",
    "seo"
  ],
  "script": [
    "Script / copy",
    "writer"
  ],
  "shoot": [
    "Doctor shoot",
    "video"
  ],
  "make": [
    "Make faceless video",
    "video"
  ],
  "design": [
    "Design creative",
    "video"
  ],
  "edit": [
    "Edit",
    "editor"
  ],
  "sappr": [
    "Script approval",
    "head"
  ],
  "final": [
    "Final approval",
    "head"
  ],
  "sched": [
    "Schedule",
    "social"
  ],
  "posted": [
    "Post & live link",
    "social"
  ],
  "brief": [
    "Ad brief",
    "perf"
  ],
  "launch": [
    "Launch ad",
    "perf"
  ],
  "read": [
    "Day-3 read",
    "perf"
  ],
  "decide": [
    "Weekly decision",
    "head"
  ],
  "topic": [
    "Topic",
    "writer"
  ]
}

export const targets = {
  "Platform change": 2,
  "Trend": 3,
  "Competitor": 3,
  "Audience": 3,
  "Keyword": 5
}

export const slots = [
  ["ig","Reel","Doctor shoot","Mon Wed Fri"],
  ["ig","Reel","Faceless video","Tue Thu Sat"],
  ["ig","Carousel","Design","Tue Thu Sat"],
  ["yt","Long video","Doctor shoot","Sun"],
  ["yt","Short","Repurpose","Wed Sat"],
  ["gbp","GBP post","Design","Mon Thu"],
  ["web","Blog","Text","Fri"],
  ["wa","WhatsApp broadcast","Text","Sat"]
]

export const rules = [
  ["all","*","script","No cure, guarantee, timeline or \"100%\" claims. Run the claim checker",1],
  ["all","*","script","Speak to the parent, never diagnose (\"your child has…\" is not allowed)",1],
  ["all","*","script","One idea, one call to action",1],
  ["all","*","script","Every fact has a source; Dr. Garg's method explained in simple words",1],
  ["all","*","sappr","Brand voice: warm, hopeful, expert, honest",1],
  ["all","*","sappr","Fits the month theme and the funnel stage in the plan",1],
  ["all","*","final","Patient faces, names or reports only with written consent on file",1],
  ["all","*","final","Logo, clinic name and the correct phone or link are right",1],
  ["all","*","kw","Primary keyword chosen from what parents actually search (Google suggest, YouTube search, Search Console)",1],
  ["all","*","kw","2 to 4 secondary keywords and the search intent noted",1],
  ["ig","*","plan","Mix each week: reels for reach, carousels for saves, stories for trust, one collab a month",0],
  ["ig","*","plan","Shares (sends) and watch time are the strongest signals; plan pieces parents will send to a partner",0],
  ["ig","*","plan","Post only original content; reposts with other apps' watermarks are pushed down",1],
  ["ig","Reel|Short","kw","Keyword phrase for the caption's first line and the on-screen title (Instagram search reads both)",1],
  ["ig","*","kw","3 to 5 specific hashtags (niche + location), not 30 generic ones",1],
  ["ig","Reel","script","Hook in the first 1 to 2 seconds, spoken and written on screen",1],
  ["ig","Reel","script","30 to 60 seconds for most reels; longer only for a story that holds attention",0],
  ["ig","Reel","script","A payoff at the end that rewards watching to the last second (helps replays)",0],
  ["ig","Carousel","script","Slide 1 is a hook headline, last slide is a save/share call to action",1],
  ["ig","Carousel","script","7 to 10 slides, one point per slide, large text",0],
  ["ig","Reel|Short","shoot","Vertical 9:16, 1080×1920, face well lit, clean audio with a lapel mic",1],
  ["ig","Reel|Short","shoot","First frame already shows the doctor or the action (no slow intro)",1],
  ["ig","Reel","shoot","Shoot 2 extra hook takes for testing",0],
  ["ig","Reel|Short","edit","Burned-in captions, large and inside the safe zone (away from the bottom 20% and the right edge)",1],
  ["ig","Reel|Short","edit","Cut every pause; a visual change every 2 to 3 seconds",1],
  ["ig","Reel","edit","Cover frame with a 3 to 5 word title that reads well in the 3:4 grid",1],
  ["ig","Reel","edit","Music low under the voice; use a trending audio only if it fits",0],
  ["ig","Carousel|Post","design","4:5 portrait (1080×1350); text readable on a phone without zoom",1],
  ["ig","Carousel|Post","design","Brand fonts and colours; Manovaidya mark small on each slide",1],
  ["ig","Reel","make","Faceless reels: real B-roll or simple animation, never stock clips that look fake",1],
  ["ig","*","sched","Caption: first line is the hook with the keyword, then value, then one call to action",1],
  ["ig","*","sched","Alt text written; location set to Noida",1],
  ["ig","Reel","sched","Cover selected and \"Share to Facebook\" decided",1],
  ["ig","*","sched","Scheduled at the best time from Insights (usually 7-9 pm for parents)",1],
  ["ig","*","sched","Collaborator or doctor account tagged where relevant",0],
  ["ig","*","posted","Reply to every comment in the first hour",1],
  ["ig","*","posted","Share the post to stories with a poll or question sticker",1],
  ["ig","*","posted","Pin a helpful comment (FAQ answer or booking line)",0],
  ["ig","*","posted","After 7 days: note reach, saves, shares, follows and leads",1],
  ["fb","*","plan","Facebook reaches older parents and grandparents; reels plus longer text posts and parent groups",0],
  ["fb","*","sched","Native upload (not a YouTube link); captions on",1],
  ["fb","*","sched","Ask a real question; avoid \"comment YES\" engagement bait (Facebook pushes it down)",1],
  ["fb","*","sched","Links go in the first comment, not the post text",0],
  ["fb","*","posted","Reply to comments and share to 1 relevant parent group where allowed",0],
  ["yt","*","plan","YouTube is the search and trust engine: answer one parent question fully per video",0],
  ["yt","Long video","kw","Title keyword chosen from YouTube search suggestions; check competitor titles",1],
  ["yt","*","kw","Title under 60 characters with the keyword near the start",1],
  ["yt","Long video","kw","Description: keyword in the first 2 lines, chapters, links, 3 hashtags",1],
  ["yt","Long video","script","First 30 seconds: promise what they will learn and show why to stay",1],
  ["yt","Long video","script","Chapters planned; a pattern break every 60 to 90 seconds",0],
  ["yt","Long video","script","End with the next video to watch (end screen)",1],
  ["yt","Short","script","Under 60 seconds, loops cleanly, one point",1],
  ["yt","Long video","shoot","Horizontal 16:9, two angles or a zoom cut for variety",0],
  ["yt","Long video","design","Thumbnail: 3 to 4 big words, a clear face with emotion, high contrast, readable at phone size",1],
  ["yt","Long video","design","Thumbnail and title tell one story together (do not repeat the title)",1],
  ["yt","Long video","edit","Chapters with time stamps, captions file uploaded",1],
  ["yt","Short","edit","Cut from the long video with a link to it (Related video)",1],
  ["yt","*","sched","Playlist chosen, end screen and cards added",1],
  ["yt","*","sched","Thumbnail uploaded; A/B test 2 to 3 thumbnails where available",0],
  ["yt","*","posted","Pin a comment with the booking link and a question",1],
  ["yt","*","posted","After 7 days: click-through rate and average view duration noted",1],
  ["gbp","*","plan","Post every week; Google Business posts help local search for \"child development clinic Noida\"",0],
  ["gbp","*","kw","Local keyword plus Noida or sector name in the first sentence",1],
  ["gbp","*","design","Real clinic photo (not stock), 4:3, no heavy text",1],
  ["gbp","*","sched","Button set to \"Book\" or \"Call\"; the offer or event has dates",1],
  ["gbp","*","posted","Answer new questions and reviews the same day",1],
  ["web","*","plan","Health topics need expertise: doctor byline or medical review on every article",1],
  ["web","Blog|Website page","kw","Primary keyword in the URL, title, H1 and first 100 words",1],
  ["web","Blog","kw","H2s from \"People also ask\" and real parent questions from sales calls",1],
  ["web","Blog","script","Answer the search intent in the first paragraph",1],
  ["web","Blog","script","FAQs (3 to 5) with short answers, plus 3 internal links and 1 trusted outside source",1],
  ["web","Blog","script","Meta title under 60 and description under 155 characters",1],
  ["web","*","design","Images compressed (WebP), alt text with the keyword",1],
  ["web","*","sched","FAQ and article schema added; author and reviewer shown",1],
  ["web","*","sched","Published date set; request indexing in Search Console",1],
  ["web","*","posted","Shared on social and WhatsApp; ranking checked after 30 days",0],
  ["wa","*","plan","At most one marketing broadcast a week; value first, offer second",1],
  ["wa","*","script","Under 500 characters, starts with the parent's name, one link only",1],
  ["wa","*","script","Opt-out line at the end",1],
  ["wa","*","sched","Approved template selected; sent 10-12 am or 7-8 pm, never at night",1],
  ["wa","*","posted","Replies answered within 2 hours; opt-outs removed",1],
  ["meta","*","brief","One variable per test (hook, creative, audience, offer or form); write the hypothesis",1],
  ["meta","*","brief","Budget enough for about 50 results a week per ad set, or test at campaign level",0],
  ["meta","*","script","Meta health policy: never imply you know the viewer's condition (\"Does your child have autism?\" is not allowed)",1],
  ["meta","*","script","No before/after, no cure or result promises, no fear",1],
  ["meta","*","script","Primary text: hook line, 2 benefit lines, call to action; headline under 40 characters",1],
  ["meta","*","make","3-second hook, captions on, works with sound off",1],
  ["meta","*","design","Sizes: 4:5 for feed and 9:16 for stories/reels, key text inside safe zones",1],
  ["meta","*","edit","Captions on, logo in the first 3 seconds, 15 to 30 seconds",1],
  ["meta","*","launch","Naming: Month | Audience | Variable | Version",1],
  ["meta","*","launch","UTM tags added; pixel and conversions API events firing",1],
  ["meta","*","launch","Lead form has 2 qualifying questions (age of child, city)",0],
  ["meta","*","launch","Do not edit budgets or targeting during the first 7 days unless clearly wasting money",1],
  ["meta","*","read","Day 3: hook rate, CTR, cost per lead; stop only if cost per lead is over 2× target after spending 1.5× target",1],
  ["meta","*","decide","Decide on cost per qualified lead, not cost per lead",1],
  ["meta","*","decide","Write the learning so next week's brief uses it",1],
  ["gads","*","brief","Search themes from the keyword bank; exact and phrase match first",1],
  ["gads","*","script","15 headlines and 4 descriptions; keyword in at least 3 headlines",1],
  ["gads","*","script","Healthcare policy: no guaranteed outcomes",1],
  ["gads","*","launch","Location: Noida + 25 km; call asset and location asset on",1],
  ["gads","*","launch","Conversion tracking tested (form + call)",1],
  ["gads","*","read","Search terms report checked; add negative keywords",1],
  ["gads","*","decide","Move budget to keywords with the lowest cost per qualified lead",1]
]

export const responsibilities = {
  "head": [
    "Sets the monthly strategy and platform targets (1st-2nd)",
    "Approves the plan (by the 7th), scripts and final files",
    "Runs the Monday ad review with the Performance Marketer",
    "Approves new playbook rules"
  ],
  "writer": [
    "Weekly research: platform changes, trends, competitors",
    "Fills topics from the idea inbox and research",
    "Writes scripts and ad copy in the Studio",
    "Follows the script checklist for each platform"
  ],
  "seo": [
    "Keywords, hashtags and search titles for every piece (24 days before posting)",
    "YouTube titles and descriptions, blog SEO and publishing",
    "Logs 5 keyword findings a week"
  ],
  "video": [
    "Books and runs doctor shoot batches",
    "Makes faceless videos and designs, thumbnails",
    "Follows the shoot, design and create checklists"
  ],
  "editor": [
    "Edits doctor videos and cuts Shorts",
    "Captions, formats and safe zones per platform",
    "Uploads finals to Drive and links them"
  ],
  "social": [
    "Schedules with the posting checklist per platform",
    "Adds the live link; first-hour replies",
    "Logs 3 audience insights a week from comments and DMs"
  ],
  "perf": [
    "Writes ad briefs every Tuesday (3 to 5 tests)",
    "Launches Mondays with the launch checklist",
    "Day-3 read; daily spend check; competitor ad library"
  ],
  "med": [
    "Reviews scripts and ad claims marked for the doctor",
    "Confirms shoot times"
  ]
}

export const workflow = [
  [
    "Research (weekly)",
    "Strategist, SEO, Social, Performance log platform changes, trends, competitors, audience questions and keywords",
    "pplay"
  ],
  [
    "Strategy (1st-2nd)",
    "Marketing Head sets the theme, funnel mix and per-platform weekly targets (slot template)",
    "cplan"
  ],
  [
    "Ideas and topics (3rd-6th)",
    "Strategist fills each slot from the idea inbox and research; Head approves the plan by the 7th",
    "cplan"
  ],
  [
    "Keywords",
    "SEO adds keyword, hashtags and title for each piece, 24 days before posting",
    "cprod"
  ],
  [
    "Script",
    "Writer writes in the Studio using the platform checklist",
    "wdesk"
  ],
  [
    "Approval",
    "Doctor (if marked) then Marketing Head",
    "cprod"
  ],
  [
    "Make",
    "Shoot batches, faceless videos or designs, with platform checklists",
    "cprod"
  ],
  [
    "Edit and final approval",
    "Editor finishes; Head approves the final file",
    "cprod"
  ],
  [
    "Schedule and post",
    "Social Manager ticks the posting checklist, schedules, adds the live link and engages",
    "cprod"
  ],
  [
    "Learn",
    "Results after 7 days; good hooks go to the library; findings become rules",
    "wdesk"
  ]
]
