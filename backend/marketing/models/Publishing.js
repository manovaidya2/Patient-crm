import mongoose from "mongoose";
import { ROLE_KEYS } from "../config/roles.js";

import { operatingTables } from "../config/operatingTables.js";
export const groups = {
  team: ["member"],
  training: ["train", "fbk"],
  sops: ["sop"],
  assets: ["asset", "tool", "learn"],
  tech: ["tech"],
  connect: ["integ"],
  scale: ["branch"],
  approve: [],
  growth: ["refer", "pr", "cr", "lp"],
  pr: ["prpipe", "media", "cover", "angle"],
  orm: ["orm"],
  social: ["soc"],
  cstrat: ["cwcamp"],
  content: [],
  cauto: [],
  seoap: [],
};
export const tables = {
  ...operatingTables,
  refer: {
    title: "Referral tracker",
    add: "Add referral",
    cols: [
      ["who", "Referring family"],
      ["lead", "Referred lead"],
      ["st", "Status", "sel", ["Referred", "Contacted", "Consulted", "Became patient", "Lost"]],
      ["rw", "Thank-you or reward"],
      ["d", "Date", "date"],
    ],
  },
  pr: {
    title: "PR and media",
    add: "Add outreach",
    cols: [
      ["out", "Outlet or platform"],
      ["ty", "Type", "sel", ["Article", "Podcast", "TV", "Newspaper", "Guest post", "Award", "Directory"]],
      ["pitch", "Pitch or topic"],
      ["st", "Status", "sel", ["Idea", "Pitched", "Accepted", "Published", "Declined"]],
      ["link", "Link"],
    ],
  },
  cr: {
    title: "Creators and collaborations",
    add: "Add creator",
    cols: [
      ["n", "Creator or account"],
      ["pl", "Platform"],
      ["aud", "Audience fit"],
      ["st", "Status", "sel", ["Target", "Contacted", "Agreed", "Live", "Done"]],
      ["dl", "Deliverable"],
      ["res", "Result"],
    ],
  },
  lp: {
    title: "Landing pages and conversion tests",
    add: "Add page",
    cols: [
      ["pg", "Page"],
      ["src", "Traffic source"],
      ["vis", "Visitors per week", "number"],
      ["ld", "Leads per week", "number"],
      ["test", "Test idea"],
      ["st", "Status", "sel", ["Idea", "Running", "Won", "Lost"]],
    ],
  },
  orm: {
    title: "Reviews and mentions",
    add: "Log a review or mention",
    cols: [
      ["d", "Date", "date"],
      ["pl", "Platform", "sel", ["Google", "Practo", "Justdial", "Facebook", "Instagram", "YouTube", "Quora", "Other"]],
      ["rt", "Rating (1-5)", "number"],
      ["sent", "Sentiment", "sel", ["Positive", "Neutral", "Negative"]],
      ["txt", "Review or mention"],
      ["st", "Status", "sel", ["New", "Replied", "Escalated", "Resolved"]],
      ["ow", "Responsible", "sel", "ROLES"],
      ["due", "Reply by", "date"],
      ["resp", "Our reply"],
      ["link", "Link"],
    ],
  },
  prpipe: {
    title: "PR pipeline",
    add: "Add story or release",
    cols: [
      ["t", "Story or release"],
      [
        "ty",
        "Type",
        "sel",
        ["Press note", "Guest article", "Podcast", "TV or video", "Interview", "Awareness-day note"],
      ],
      ["st", "Stage", "sel", ["Idea", "Drafting", "Medical review", "Pitched", "Published"]],
      ["ow", "Owner", "sel", "ROLES"],
      ["due", "Due", "date"],
      ["target", "Target outlets"],
      ["link", "Link"],
    ],
  },
  media: {
    title: "Media and creator contacts",
    add: "Add contact",
    cols: [
      ["n", "Name"],
      ["out", "Outlet or channel"],
      ["ty", "Type", "sel", ["Journalist", "Editor", "Podcaster", "Blogger", "Creator", "Directory"]],
      ["ctc", "Contact"],
      ["st", "Status", "sel", ["Not contacted", "Contacted", "Replied", "Active"]],
      ["nx", "Next step"],
    ],
  },
  cover: {
    title: "Coverage log",
    add: "Log coverage",
    cols: [
      ["d", "Date", "date"],
      ["out", "Outlet"],
      ["ty", "Type", "sel", ["Article", "Podcast", "TV", "Newspaper", "Guest post", "Directory"]],
      ["link", "Link"],
      ["reach", "Estimated reach", "number"],
      ["sent", "Tone", "sel", ["Positive", "Neutral", "Negative"]],
      ["nt", "Note"],
    ],
  },
  angle: {
    title: "Story angles",
    add: "Add angle",
    cols: [
      ["t", "Story angle"],
      ["sp", "Spokesperson"],
      ["proof", "Proof needed"],
      ["st", "Status", "sel", ["Idea", "Ready", "Used"]],
    ],
  },
  soc: {
    title: "Growth log",
    add: "Add weekly numbers",
    cols: [
      ["d", "Date", "date"],
      ["pl", "Platform", "sel", ["Instagram", "Facebook", "YouTube", "WhatsApp channel"]],
      ["fol", "Followers or subscribers (total)", "number"],
      ["org", "New from organic", "number"],
      ["paid", "New from paid", "number"],
      ["reach", "Reach", "number"],
      ["eng", "Engagements", "number"],
      ["clk", "Link clicks", "number"],
      ["enq", "Enquiries", "number"],
      ["sp", "Growth spend ₹", "number"],
    ],
  },
  cwcamp: {
    title: "Campaigns and series",
    add: "Add campaign",
    cols: [
      ["n", "Campaign or series", "text"],
      ["m", "Month", "text"],
      ["goal", "Goal", "text"],
      ["fmts", "Formats", "text"],
      ["st", "Status", "sel", ["Planned", "Running", "Done"]],
    ],
  },
};
export const records = {};
for (const [key, table] of Object.entries(tables)) {
  const schema = { createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, seedKey: String };
  table.cols.forEach(([name, , type, options], index) => {
    schema[name] =
      type === "number"
        ? { type: Number, min: name === "rt" ? 1 : 0, max: name === "rt" ? 5 : undefined }
        : {
            type: String,
            trim: true,
            required: index === 0 || type === "sel",
            enum: options === "ROLES" ? ROLE_KEYS : options,
            maxlength: 5000,
          };
  });
  records[key] = mongoose.model("Publishing_" + key, new mongoose.Schema(schema, { timestamps: true }));
}
