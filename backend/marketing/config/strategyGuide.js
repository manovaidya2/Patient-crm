// Default wording and order from the supplied Business OS. Database overrides take precedence.
export const strategyGuide = {
  funnel: [
    {
      stage: "Awareness",
      who: "Parents who do not know us yet",
      content: "Education reels, shorts, blogs, SEO, GBP posts",
      measure: "Reach, video views, follows, search impressions",
      section: "Top of funnel",
    },
    {
      stage: "Consideration",
      who: "Comparing options, learning how we work",
      content: "Doctor explainers, Neuro-Ayurveda, FAQs, case studies",
      measure: "Profile visits, saves, link clicks, assessment starts",
      section: "Top of funnel",
    },
    {
      stage: "Engagement",
      who: "Following, replying, ready to ask",
      content: "Lives, Q&A, WhatsApp channel, retargeting",
      measure: "Replies, DMs, WhatsApp chats, return visits",
      section: "Middle",
    },
    {
      stage: "Decision",
      who: "Ready to book",
      content: "Consultation walkthrough, reviews, free assessment, offers",
      measure: "Appointments booked, show-up rate",
      section: "Bottom",
    },
    {
      stage: "Retention",
      who: "Current families",
      content: "Progress milestones, parent community, referral ask",
      measure: "Follow-up attendance, reviews, referrals",
      section: "After purchase",
    },
  ],
  watch: [
    {
      title: "Search trends",
      body: "Check what parents search for each month (Search Console, Google Trends). Feed the keyword list.",
    },
    { title: "Platform changes", body: "Weekly scan of each platform; log in the Updates tab of the Platforms Hub." },
    {
      title: "Competitor ads",
      body: "Look at the public Meta Ad Library for competitor ads each month: hooks, offers, claims.",
    },
    {
      title: "Seasonal calendar",
      body: "Board exams, school reopening, Autism Awareness Month, Mental Health Day, festivals.",
    },
    { title: "Regulation", body: "Ayurveda advertising rules and platform health policies change; review quarterly." },
    {
      title: "AI search",
      body: "See how AI assistants and Google describe Manovaidya; fix gaps with clear website content.",
    },
  ],
  positioning: [
    "Neuro-Ayurveda for child development and mental health: root-cause care that families can follow and measure.",
    "Ayurveda-led mental health is an open category. Most centres sell therapy; Manovaidya offers a structured Neuro-Ayurveda plan, family guidance and progress tracking. The brand should be known for three things: clarity for confused parents, structure (5 pillars, 6-step care process), and proof.",
  ],
  pillars: [
    "Root-cause understanding",
    "Evidence-informed assessment",
    "Personalised care plans",
    "Holistic intervention",
    "Continuous monitoring and support",
  ],
  voice: [
    {
      tone: "good",
      label: "Use",
      value:
        "support, guidance, personalised plan, root cause, structured, progress tracking, family involvement, evidence-informed, may help",
    },
    {
      tone: "bad",
      label: "Avoid",
      value:
        "cure, guaranteed, 100%, permanent, miracle, reverse autism, no side effects, best in India, thousands cured",
    },
    {
      tone: "info",
      label: "Tone",
      value:
        "Calm, kind, clear. Speak to the parent as a partner. Short sentences. Hindi and English as the audience prefers.",
    },
  ],
  messages: [
    { label: "Promise", value: "From confusion to clarity: a personalised plan for your child's development." },
    { label: "Why us", value: "Neuro-Ayurveda by Dr. Ankush Garg; 5-pillar approach; progress you can see." },
    { label: "Proof", value: "Parent stories (with consent), doctor explainers, structured progress tracking." },
    { label: "Next step", value: "Free assessment, then consultation (clinic in Noida or online)." },
  ],
};
