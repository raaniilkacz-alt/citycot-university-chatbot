import math
import re
import threading
import unicodedata
from difflib import SequenceMatcher
import json
import os

from flask import Flask, render_template, request, jsonify

import semantic_matcher

app = Flask(__name__)


@app.context_processor
def asset_version():
    """Add ?v=<last change> to CSS/JS links so browsers always load the newest files."""
    static_dir = os.path.join(app.root_path, "static")
    try:
        stamp = max(int(os.path.getmtime(os.path.join(static_dir, name)))
                    for name in ("style.css", "script.js"))
    except OSError:
        stamp = 0
    return {"asset_version": stamp}


# ---------------------------------------------------------------------------
# FAQ Database: the university's official questions and answers live in
# faq_database.json. Edit that file to add or change FAQs; the chatbot only
# ever returns these stored answers, it never writes its own.
# ---------------------------------------------------------------------------
FAQ_DATABASE_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "faq_database.json")


def load_faq_database(path=FAQ_DATABASE_PATH):
    """Return (OFFICES_DATA, FAQ_KEYWORDS_BY_OFFICE, FAQ_ENTRIES) from the JSON database.

    Each FAQ has a Somali answer ("answer") and an English one ("answer_en").
    An empty answer means the office has not supplied it yet.
    """
    with open(path, encoding="utf-8") as handle:
        database = json.load(handle)
    offices, keywords, entries = {}, {}, []
    for office in database["offices"]:
        key = office["key"]
        offices[key] = {
            "title": office.get("title", key),
            "title_so": office.get("title_so", office.get("title", key)),
            "desc": office.get("desc", ""),
            "icon": office.get("icon", "fa-circle-question"),
            "faqs": {faq["question"]: faq["answer"] for faq in office["faqs"]},
        }
        # Keywords + alternative phrasings students use for each question.
        keywords[key] = {faq["question"]: tuple(faq.get("keywords", ())) for faq in office["faqs"]}
        for faq in office["faqs"]:
            entries.append({
                "office": key,
                "question": faq["question"],
                "answer_so": faq.get("answer", "") or "",
                "answer_en": faq.get("answer_en", "") or "",
                "keywords": tuple(faq.get("keywords", ())),
                "question_en": faq.get("question_en", ""),
                "question_so": faq.get("question_so", ""),
            })
    return offices, keywords, entries


OFFICES_DATA, FAQ_KEYWORDS_BY_OFFICE, FAQ_ENTRIES = load_faq_database()

# Include the database's explicit bilingual question fields in semantic search.
# These are search examples only; answers still come verbatim from FAQ_ENTRIES.
FAQ_SEMANTIC_PHRASES_BY_OFFICE = {
    office_key: {
        entry["question"]: tuple(dict.fromkeys((
            *entry["keywords"], entry.get("question_so", ""), entry.get("question_en", "")
        )))
        for entry in FAQ_ENTRIES if entry["office"] == office_key
    }
    for office_key in OFFICES_DATA
}


# Every word in a synonym group is replaced by the group's canonical word, so a
# Somali word, its English equivalent and common misspellings all match alike.
SYNONYMS = {}


def _syn(canonical, *variants):
    for variant in variants:
        SYNONYMS[variant] = canonical


# Kept from the earlier synonym list.
_syn("exam", "exams", "examinations")
_syn("date", "goormee", "goormay")
_syn("fee", "fees")
_syn("registration", "enrollment")
_syn("admission", "admission", "admissions")

_syn("wifi", "wifi", "wireless", "internet", "hotspot", "network")
_syn("email", "email", "gmail", "mail")
_syn("password", "password", "passcode", "pasword", "passwrd", "kalmad", "kalmadda")
_syn("forgot", "forgot", "forget", "forgotten", "forgetting", "ilaaway", "ilaawey", "ilaawday",
     "ilaaw", "ilowday", "reset", "recover", "recovery")
_syn("login", "login", "log", "signin")
_syn("portal", "portal", "portalka", "account")
_syn("lms", "lms", "elearning", "moodle", "blackboard")
_syn("online", "online", "onlayn")
_syn("lab", "lab", "laboratory", "laboratories")
_syn("ict", "ict")
_syn("connect", "connect", "connected", "connection", "join", "xir", "xirmaa", "xirmo", "xiri", "access")
_syn("open", "open", "opened", "opening", "hour", "furan", "furmaa", "furantaa", "furitaanka")
_syn("open", "furaa", "furtaa", "furmaan", "furanto", "lafuraa", "la furaa", "furantahay")
_syn("hour", "hour", "hours", "saacad", "saacada", "saacadda", "saacadaha", "saacadee", "saacaddee",
     "xili", "xilii", "xiliga", "xilliga", "xilima", "xilimaa", "xillima", "xillimaa",
     "waqtigee", "wakhtigee", "waqtiyada", "wakhtiyada")
_syn("exam", "exam", "examination", "imtixaan", "imtixaanka", "imtixaanada", "imtixaanaada",
     "imtixaanno", "test", "quiz")
_syn("midterm", "midterm")
_syn("final", "final", "finals")
_syn("timetable", "timetable", "schedule", "jadwal", "jadwalka", "calendar")
_syn("date", "date", "when", "goorma", "taariikh", "taariikhda", "maalin", "day")
_syn("rule", "rule", "regulation", "xeer", "xeerarka", "xeerar", "policy")
_syn("eligible", "eligible", "eligibility", "qualify", "qualified", "allowed", "allow", "permitted")
_syn("require", "require", "required", "requirement", "need", "must", "shuruud", "shuruudaha", "looga", "baahan")
_syn("bring", "bring", "carry", "keeno", "keeni")
_syn("attendance", "attendance", "imaanshaha", "attend")
_syn("minimum", "minimum", "least", "lowest", "min")
_syn("cheat", "cheat", "cheating", "cheater", "plagiarism", "caught")
_syn("penalty", "penalty", "punishment", "punish", "consequence", "ciqaab", "ciqaabta", "sanction")
_syn("result", "result", "natiijo", "natiijada", "natiijooyinka", "natiijooyin", "score", "outcome")
_syn("gpa", "gpa", "cgpa")
_syn("grade", "grade", "grading", "daraja", "darajaynta", "letter", "pass", "passing", "fail", "failed", "failing")
_syn("mark", "mark", "dhibco", "dhibcaha", "point")
_syn("percent", "percent", "percentage")
_syn("distribution", "distribution", "distributed", "distribute", "breakdown", "qaybinta", "qaybiyaa",
     "qaybsan", "graded", "weight", "weighted")
_syn("assignment", "assignment", "homework", "activity", "activities")
_syn("appeal", "appeal", "rafcaan", "rafcaanka", "objection", "dispute", "disagree")
_syn("remark", "remark", "recheck", "review", "reviewed")
_syn("resit", "resit", "supplementary", "supplemental", "retake")
_syn("miss", "miss", "missed", "missing", "absent", "absence", "seego", "seegay", "seegtay", "maqnaa")
_syn("sick", "sick", "sickness", "illness", "ill", "jiro", "jiray", "jirro", "jiranaa", "jiran", "xanuunsan", "disease", "hospital", "emergency",
     "degdeg")
_syn("reexam", "reexam")
_syn("fee", "fee", "cost", "price", "charge", "lacag", "lacagta", "lacagaha", "lacagtiisa", "amount",
     "much", "tariff", "kharash", "kharashka", "lacagtiisu", "lacagteeda", "qiimaha")
_syn("pay", "pay", "paid", "paying", "payment", "bixi", "bixiyo", "bixin", "bixinta", "bixiyaa", "bixinaa")
_syn("tuition", "tuition", "waxbarasho", "waxbarashada")
_syn("installment", "installment", "instalment", "partial", "qaybo", "75")
_syn("late", "late", "delay", "delayed", "overdue", "daahiyo", "daahay", "daahitaan", "ganaax", "fine")
_syn("deadline", "deadline", "due", "dambeeyso", "dambeeya", "dambeysa")
_syn("receipt", "receipt", "rasiid", "rasiidka", "boono")
_syn("balance", "balance", "owe", "owed", "outstanding", "remaining", "haraaga")
_syn("refund", "refund", "refunded", "celin", "celinaya")
_syn("scholarship", "scholarship", "deeq", "deeqo", "deeqda", "bursary", "grant")
_syn("discount", "discount", "dhimis", "reduction")
_syn("sibling", "sibling", "walaalo", "walaal", "brother", "sister", "twin")
_syn("highperf", "highperf")
_syn("bank", "bank", "bangi", "bangiga", "bankiga")
_syn("evc", "evc", "zaad", "sahal", "edahab", "mobile", "wallet")
_syn("cashier", "cashier", "cash")
_syn("method", "method", "way")
_syn("paymethod", "paymethod")
_syn("clear", "clear", "cleared", "complete", "completed", "settle", "settled", "unpaid", "dhammaystir")
_syn("sit", "sit", "enter", "geli", "galo", "gala", "galaa", "gal", "gali", "lagalaa", "lagala", "lagalo",
     "lageli", "take")
_syn("program", "program", "programs", "programme", "programmes", "barnaamij", "barnaamijka",
     "barnaamijyada", "degree", "major")
_syn("faculty", "faculty", "faculties", "kuliyad", "kulliyad", "kuliyado", "kulliyado", "kulliyadood",
     "kuliyadood", "college")
_syn("course", "course", "courses", "subject", "subjects", "maaddo", "maaddada", "maado", "maadada", "koorso")
_syn("class", "class", "classes", "lecture", "lectures", "fasal", "fasallo", "fasallada", "fasalka", "casharro")
_syn("evening", "evening", "night", "habeen", "habeenkii", "galab", "weekend")
_syn("holiday", "holiday", "holidays", "break", "breaks", "vacation", "fasax", "fasaxa", "fasaxyada", "nasasho",
     "nasashada")
_syn("ceremony", "ceremony", "xaflad", "xafladda")
_syn("withdraw", "withdraw", "withdrawal", "baxo", "baxaa", "quit")
_syn("change", "change", "switch", "beddeli", "bedeli", "beddelo", "beddelaa")
_syn("language", "language", "luqad", "luqadda", "af")
_syn("advisor", "advisor", "adviser", "taliye", "taliyaha", "taliyahaaga")
_syn("application", "application", "apply", "applying", "codsi", "codsiga", "codsan")
_syn("registration", "registration", "register", "registering", "enrol", "enroll", "enrolment",
     "diiwaangelin", "diiwaangelinta")
_syn("graduation", "graduation", "graduate", "qalinjebin", "qalinjebinta", "qalinjabinta", "qalinjabin")
_syn("transcript", "transcript", "transkript", "transkiript", "transcrip", "transcripts")
_syn("idcard", "idcard", "kaar", "kaarka", "kaarkii", "kaarkayga", "kaarkeyga", "kaarkaga", "kaarkaygii", "kaarbadal", "id", "card", "cards")
_syn("replace", "replace", "replacement", "replaced", "badal", "beddel", "lumay", "lost", "lumi")
_syn("otherfee", "otherfee")
_syn("service", "service", "adeeg", "adeegyada")
_syn("library", "library", "libraries", "maktabad", "maktabadda", "maktabada", "makatabada")
_syn("elibrary", "elibrary")
_syn("book", "book", "books", "buug", "buuga", "buwaag")
_syn("borrow", "borrow", "borrowing", "loan", "amaah", "amaahdaa", "amaahdo", "amah")
_syn("print", "print", "printing", "printer", "printers", "printero", "daabac", "daabaco", "daabacadu")
_syn("computer", "computer", "computers", "kombiyuutar", "kombiyuutarro", "combuer", "pc")
_syn("contact", "contact", "phone", "telephone", "telefoon", "telefoonka", "xiriir")
_syn("location", "location", "located", "address", "direction", "directions", "cinwaan", "cinwaanka",
     "jihada", "taal", "taala", "taalaa", "taallaa", "yaal", "yaala", "yaalaa", "yaalaan", "yaallaan",
     "kutaal", "kuyaal", "kuyaala", "kuyaalaan", "kuyaallaan", "kutaallaa", "situated", "find")
_syn("campus", "campus", "campuses", "xarun", "xarumo", "xarumaha", "xarunta", "xarum", "kambas",
     "branch", "branches", "laamaha", "dhismaha", "building", "buildings")
_syn("imisa", "imisa", "imise", "mise", "immisa", "imissa")

SUFFIXES = ("yaasha", "aada", "yada", "ada", "aha", "ing", "ies", "es", "ka", "ga", "ta", "da", "yo", "ya", "s")


def _strip_suffix(word):
    """Remove common Somali definite/plural endings and English inflections."""
    for suffix in SUFFIXES:
        if len(word) > len(suffix) + 2 and word.endswith(suffix):
            return word[:-len(suffix)] + ("y" if suffix == "ies" else "")
    return word


def normalize_text(value):
    """Normalize text for matching without changing the official FAQ content."""
    # "IT" (information technology) would otherwise become the English word "it".
    value = re.sub(r"\bIT\b", " infotech ", value or "")
    # "diwaan galaa", "is diiwaan gelin" -> one word for registering.
    value = re.sub(r"(?i)\b(?:is\s*)?di{1,2}waan\s*g[ae]l\w*", " diiwaangelin ", value)
    # Treat common Somali compound spellings as the same fee/payment topic.
    value = re.sub(r"(?i)\blacag(?:ta)?[\s-]*(?:(?:loo|la|lagu)\s*)?bix(?:i|in)\w*\b", " fee pay ", value)
    # Normalize attached prefixes and inflections: "loobixiyaana", "bixinta".
    value = re.sub(r"(?i)\b(?:loo|lagu|la)?bix(?:i|in)\w*\b", " pay ", value)
    value = unicodedata.normalize("NFKD", value)
    value = "".join(char for char in value if not unicodedata.combining(char))
    value = value.lower().replace("'", "").replace("’", "")
    value = re.sub(r"[^a-z0-9$]+", " ", value)
    normalized_words = []
    for word in value.split():
        # Look the word up as written first (e.g. "miss", "sibling"), then
        # without its ending (e.g. "imtixaanadii" -> "imtixaan" -> "exam").
        if word in SYNONYMS:
            normalized_words.append(SYNONYMS[word])
            continue
        stem = _strip_suffix(word)
        normalized_words.append(SYNONYMS.get(stem, stem))
    return " ".join(normalized_words)


CONVERSATION_FILLERS = (
    "fadlan", "please", "waxaan rabaa inaan", "waxaan rabaa in aan",
    "waxaan doonayaa inaan", "waxaan doonayaa in aan", "waxaan jeclaan lahaa inaan",
    "waxaan jeclaan lahaa in aan", "ma ii sheegi kartaa", "ma ii sheegi kartaa",
    "ma ii sheegi", "ii sheeg", "ii sharax", "waxaan rabaa", "waxaan doonayaa",
    "i want to know", "i would like to know", "i would like to ask",
    "i want to ask", "can you tell me", "could you tell me", "please tell me",
    "please explain", "i have a question about", "i have question about",
    "i need to know", "i need information about", "i need help with", "help me with",
    "waxaan rabaa macluumaad ku saabsan", "waxaan u baahanahay inaan ogaado",
    "waxaan u baahanahay in aan ogaado", "waxaan rabaa in aan ogaado",
    "waxaan rabaa inaan ogaado", "waxaan rabaa inaan wax ka ogaado",
    "waxaan rabaa in aan wax ka ogaado", "ma heli karaa macluumaad ku saabsan",
    "waxaan su aal ka qabaa", "waxaan su aal ka weydiinayaa", "su aal ku saabsan",
    "wax ku saabsan", "about", "regarding", "tell me about",
)


def strip_conversation_fillers(message):
    """Remove polite lead-ins so the actual Somali/English topic is matched."""
    cleaned = f" {message} "
    # Repeat because a sentence may contain more than one lead-in.
    changed = True
    while changed:
        previous = cleaned
        for filler in CONVERSATION_FILLERS:
            normalized_filler = normalize_text(filler)
            cleaned = re.sub(
                rf"(?<![a-z0-9]){re.escape(normalized_filler)}(?![a-z0-9])",
                " ", cleaned
            )
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
        changed = cleaned != previous
    return cleaned


# ---------------------------------------------------------------------------
# Language: answer in the language the student wrote in (Somali or English).
# ---------------------------------------------------------------------------
SOMALI_MARKERS = {
    "waa", "maxaa", "maxay", "maxaan", "sidee", "sideen", "goorma", "xagee", "xaggee", "imisa",
    "intee", "leeg", "miyaa", "ma", "iyo", "ayaa", "ayay", "ayuu", "ayaan", "aan", "waxaan", "waxaa",
    "ka", "ku", "la", "loo", "lagu", "laga", "yahay", "tahay", "haddii", "hadii", "kara", "karaa",
    "karo", "kartaa", "yaa", "kee", "kuwee", "ii", "iga", "igu", "jira", "jiraa", "jirtaa", "jiraan",
    "helaa", "bixiyaa", "qaataa", "jaamacadda", "jaamacadaha", "lacagta", "lacag", "fadlan",
    "maaddo", "maaddada", "su'aal", "salaan", "mahadsanid", "nabadgelyo", "xafiiska", "maktabadda",
    "imtixaanka", "kaarka", "ardayga", "ardayda", "waxbarashada", "barnaamij", "barnaamijka",
    "sidee", "waan", "baa", "oo", "uu", "ay", "u", "kale", "dhacay", "ilaaway", "ilaawey", "lumay",
    "galaa", "gali", "geli", "furan", "xiran", "goormee", "maxuu", "tee", "kuma", "maya", "haa",
    "asc", "slm", "salamu", "assalamu", "asalaamu", "subax", "wanaagsan", "iska", "waran", "nabad",
    "maya", "waayahay", "wayahay", "hagaag", "fiican", "faahfaahin", "sharax", "kowaad", "koowaad",
    "labaad", "saddexaad", "markaa", "kadib",
}
ENGLISH_MARKERS = {
    "the", "is", "are", "was", "what", "how", "when", "where", "who", "which", "why", "do", "does",
    "did", "can", "could", "i", "my", "me", "you", "your", "a", "an", "of", "to", "for", "in", "on",
    "there", "much", "many", "get", "find", "need", "have", "has", "it", "this", "should", "will",
    "with", "and", "or", "if", "after", "before", "hello", "hi", "thanks", "thank", "please",
    "university", "fee", "fees", "pay", "much", "long", "open", "hours", "lost", "forgot", "am",
    "yes", "no", "yeah", "yep", "nope", "sure", "more", "explain", "details", "first", "second", "third",
    "great", "nice", "understood", "got",
}


def detect_language(raw_text, hint=None):
    """Return "so" or "en" for the student's message.

    Common Somali / English function words decide. When the message has none
    (e.g. "LMS password"), fall back to the interface language, then Somali.
    """
    words = re.findall(r"[a-z']+", (raw_text or "").lower().replace("’", "'"))
    so = sum(1 for w in words if w in SOMALI_MARKERS)
    en = sum(1 for w in words if w in ENGLISH_MARKERS)
    # Somali spelling patterns (doubled vowels, dh/kh, x, -ka/-ta/-da endings) break ties.
    so += 0.4 * sum(
        1 for w in words
        if w not in ENGLISH_MARKERS and (
            re.search(r"aa|ii|uu|dh|kh", w) or (len(w) > 4 and re.search(r"(ka|ta|da|ga|yada)$", w))
        )
    )
    if so > en:
        return "so"
    if en > so:
        return "en"
    return hint if hint in ("so", "en") else "so"


TEXT = {
    "greeting": {
        "so": "Salaan! Ku soo dhowow Kaaliyaha Jaamacadda CityCot. Maxaad doonaysaa inaad wax ka ogaato?",
        "en": "Hello! Welcome to the CityCot University Assistant. What would you like to ask?",
    },
    "thanks": {
        "so": "Adigaa mudan! Haddii aad su'aal kale qabto, waad i weydiin kartaa.",
        "en": "You're welcome! Feel free to ask another question.",
    },
    "bye": {
        "so": "Nabadgelyo! Mar kasta waad soo noqon kartaa.",
        "en": "Goodbye! Come back whenever you need help.",
    },
    "ask_office": {
        "so": "Su'aasha aad qabto waa maxay?",
        "en": "What would you like to ask?",
    },
    "empty": {
        "so": "Fadlan weydii su'aashaada si aan kaaga caawiyo.",
        "en": "Please type your question so I can help you.",
    },
    "not_sure": {
        "so": "Ma hubo jawaabta ku habboon su'aashaada. Fadlan si kale u weydii ama sheeg xafiiska ay khusayso.",
        "en": "I'm not sure which answer fits your question. Please rephrase it or mention the relevant office.",
    },
    "did_you_mean": {
        "so": "Fadlan qor lambarka su'aasha ku habboon.",
        "en": "Please type the number of the question that matches.",
    },
    "choose_number": {
        "so": "Fadlan dooro lambar ka mid ah kuwa kor ku qoran.",
        "en": "Please choose one of the numbers shown above.",
    },
    "clarify_topic": {
        "so": "Fadlan sheeg mowduuca aad ka hadlayso, tusaale ahaan: gelitaanka, lacag-bixinta, diiwaangelinta, ama goobta xafiisyada.",
        "en": "Please specify the topic, such as admission, fees, registration, or office locations.",
    },
    "rephrase": {
        "so": "Waa hagaag. Fadlan su'aashaada si kale u weydii ama sheeg xafiiska ay khusayso.",
        "en": "Okay. Please rephrase your question or mention the relevant office.",
    },
    "ack": {
        "so": "Waa hagaag! Haddii aad su'aal kale qabto, i weydii.",
        "en": "Great! If you have another question, just ask.",
    },
    "yes_nothing": {
        "so": "Waa hagaag. Maxaad doonaysaa inaad jaamacadda ka ogaato?",
        "en": "Okay. What would you like to know about the university?",
    },
    "follow_up": {
        "so": "Intaas ayaa ah xogta aan ka hayo su'aashan. Faahfaahin dheeraad ah, la xiriir {office}.",
        "en": "That is all the information I have on this question. For more details, please contact the {office}.",
    },
    "no_answer": {
        "so": "Jawaabta su'aashan weli laguma darin. Fadlan la xiriir {office}.",
        "en": "The answer to this question has not been added yet. Please contact the {office}.",
    },
}

GREETING_WORDS = {"hi", "hello", "hey", "salaan", "salamu", "asalaamu", "assalamu", "asc", "slm",
                  "subax", "galab", "habeen", "iska", "waran", "good", "morning", "afternoon",
                  "evening", "waryaa", "wanaagsan"}
THANKS_WORDS = {"thanks", "thank", "mahad", "mahadsanid", "mahadsanidyo", "you", "very", "much",
                "a", "lot", "aad", "badan"}
BYE_WORDS = {"bye", "goodbye", "nabadgelyo", "macsalaamo", "sagootin", "see", "later", "iyo", "nabad"}


# Short replies that only make sense in context ("haa" after "Did you mean ...?").
YES_REPLIES = {
    "haa", "ha", "haah", "haye", "hay", "haa waa", "haa waa sax", "waa sax", "sax", "saxan", "waa saxan",
    "waa kaas", "kaas", "kaas ayaa", "waa kan", "kan", "isla kaas", "dabcan", "haa dabcan",
    "yes", "yeah", "yep", "yup", "y", "sure", "correct", "right", "exactly", "of course", "yes please",
    "ok", "okay", "okey", "oki", "ok ok", "waayahay", "wayahay", "hagaag", "waa hagaag", "ok haa", "haa ok",
}
NO_REPLIES = {
    "maya", "may", "mya", "maya maya", "ma aha", "maaha", "ma ahan", "kuma", "kaas ma aha", "ma ahayn",
    "no", "nope", "nah", "not that", "no thanks", "none", "none of them", "midna", "midna ma aha",
}
ACK_REPLIES = {
    "ok", "okay", "okey", "oki", "ok ok", "waayahay", "wayahay", "hagaag", "waa hagaag", "fiican",
    "waa fiican", "aad u fiican", "sax", "waa sax", "fahmay", "waan fahmay", "waa la fahmay", "good",
    "great", "nice", "cool", "fine", "got it", "understood", "perfect", "alright", "all right",
}
FOLLOW_UP_REPLIES = {
    "sidee", "sidee kale", "sideen", "sidee?", "maxaa kale", "wax kale", "faahfaahin", "faahfaahi",
    "ii faahfaahi", "sharax", "ii sharax", "intaas kadib", "kadib", "kaddib", "markaa", "markaas",
    "how", "how so", "what else", "more", "tell me more", "more details", "details", "explain",
    "explain more", "and then", "then what", "what next",
}
ORDINALS = {
    "1": 0, "kowaad": 0, "koowaad": 0, "kan koowaad": 0, "kan kowaad": 0, "1aad": 0, "kan 1aad": 0,
    "first": 0, "the first": 0, "first one": 0, "number 1": 0, "one": 0,
    "2": 1, "labaad": 1, "kan labaad": 1, "2aad": 1, "kan 2aad": 1, "second": 1, "the second": 1,
    "second one": 1, "number 2": 1, "two": 1,
    "3": 2, "saddexaad": 2, "kan saddexaad": 2, "3aad": 2, "kan 3aad": 2, "third": 2, "the third": 2,
    "third one": 2, "number 3": 2, "three": 2,
}


def _short_reply(raw_message):
    """Lower-case the message and drop punctuation: "Haa!" -> "haa"."""
    return " ".join(re.findall(r"[a-z0-9]+", raw_message.lower().replace("’", "'").replace("'", "")))


def _is_suggestion_prompt(raw_message):
    """Recognize the assistant's own option instructions if a user resends them."""
    text = " ".join(re.findall(r"[a-z0-9]+", raw_message.lower()))
    return bool(
        re.match(r"^(?:fadlan )?(?:qor|dooro|ku jawaab) (?:lambar|lambarka|nambar|nambarka)\b", text)
        or text.startswith("fadlan dooro lambar ka mid")
        or re.match(r"^(?:please )?(?:type|choose|select|reply with) (?:the )?(?:number|option)\b", text)
        or text.startswith("please choose one of the numbers")
        or text.startswith("ma waxaad ula jeeddaa mid ka mid ah su aalahan")
        or text.startswith("did you mean one of these questions")
    )


def conversational_reply(raw_message, lang):
    """Handle greetings and common conversational turns before FAQ lookup."""
    words = set(re.findall(r"[a-z]+", raw_message.lower()))
    if not words:
        return None
    if words <= GREETING_WORDS:
        return TEXT["greeting"][lang]
    if words <= THANKS_WORDS and words & {"thanks", "thank", "mahad", "mahadsanid", "mahadsanidyo"}:
        return TEXT["thanks"][lang]
    if words <= BYE_WORDS and words & {"bye", "goodbye", "nabadgelyo", "macsalaamo", "sagootin", "nabad"}:
        return TEXT["bye"][lang]
    return None


# ---------------------------------------------------------------------------
# FAQ matching: weighted word overlap across every office's FAQs.
# Rare, specific words ("attendance", "transcript", "hostel") count far more
# than common ones ("waa", "sidee", "imisa"), so a student's own wording still
# reaches the right stored answer.
# ---------------------------------------------------------------------------
_RAW_STOPWORDS = (
    "the a an is are was were be been do does did what when where how who which why can could "
    "would should will i my me we our you your to for of in on at and or if it this that there "
    "with by from as about please tell know want like any have has get "
    "ma miyaa maa maxaa maxay maxaan sidee sideen xagee xaggee waa iyo ama aan ah ayaa ayay ayuu "
    "ayaan ka ku uu u la loo lagu laga isku waxaan waxaa tahay yahay ay oo baa waan ii iga igu "
    "kee kuwee yaa haddii hadii fadlan rabaa doonayaa karaa kara karo kartaa jiraa jirtaa jira "
    "jiraan su aal suaal sheeg xagay xageey xaggay xage xagey inaan in ogaado haa yes ok okay maya no hagaag waayahay baan waan dhacaa dhacdaa dhacaan dhaca dhacayaa dhacaysaa dhici happen happens yahay"
)
# Words that carry meaning through a synonym group ("when" -> date) are kept.
STOPWORDS = {normalize_text(w) for w in _RAW_STOPWORDS.split() if w not in SYNONYMS}

QUESTION_PREFIX = re.compile(
    r"^\s*(?:su[’']?aa?(?:lka|sha|l)\s*\d+\s*(?:\[[^\]]*\])?\s*:|\d+\.)\s*•?\s*", re.I)


def _tokens(text):
    return [t for t in normalize_text(text).split() if t not in STOPWORDS and len(t) > 1]


def _question_parts(entry):
    """Return (Somali question, English question) for display and matching."""
    text = QUESTION_PREFIX.sub("", entry["question"]).strip()
    # A bracketed part is the English version only if it reads as English.
    english = [p.strip() for p in re.findall(r"\(([^()]{12,})\)", text)
               if sum(w in ENGLISH_MARKERS for w in re.findall(r"[a-z]+", p.lower())) >= 2]
    somali = text
    for part in english:
        somali = somali.replace(f"({part})", " ")
    # Reception style: "Somali? English sentence?" without brackets.
    m = re.match(r"^(.*?\?)\s+((?:What|Where|Who|How|When|Is|Are|Do|Does|Can)\b.*)$", somali.strip())
    if m:
        somali, english = m.group(1), [m.group(2)]
    if entry.get("question_en"):
        english = [entry["question_en"]]
    if entry.get("question_so"):
        somali = entry["question_so"]
    somali = re.sub(r"\s+", " ", somali).strip()
    return somali, (english[0].strip() if english else somali)


def _build_index(entries):
    docs = []
    for entry in entries:
        somali, english = _question_parts(entry)
        phrases = [somali, english, *entry["keywords"]]
        phrase_tokens = [set(_tokens(p)) for p in phrases]
        main = set().union(*phrase_tokens) | set(_tokens(entry["question"]))
        answer = set(_tokens(entry["answer_so"] + " " + entry["answer_en"])) - main
        exact = [normalize_text(p) for p in entry["keywords"] if len(normalize_text(p).split()) >= 2]
        docs.append({"main": main, "answer": answer, "phrase_tokens": [t for t in phrase_tokens if t],
                     "exact": exact, "somali": somali, "english": english})
    df = {}
    for doc in docs:
        for token in doc["main"]:
            df[token] = df.get(token, 0) + 1
        for token in doc["answer"]:
            df[token] = df.get(token, 0) + 0.5
    total = len(docs)
    idf = {t: math.log(1 + total / n) for t, n in df.items()}
    return docs, idf


FAQ_DOCS, TOKEN_IDF = _build_index(FAQ_ENTRIES)
VOCABULARY = sorted(TOKEN_IDF)
DEFAULT_IDF = sorted(TOKEN_IDF.values())[len(TOKEN_IDF) // 2] if TOKEN_IDF else 1.0
UNKNOWN_WORD_WEIGHT = 0.3 * DEFAULT_IDF


def _closest_known_token(token):
    """Map a misspelled or differently-suffixed word onto the FAQ vocabulary."""
    if token in TOKEN_IDF or len(token) < 4:
        return token
    best, best_ratio = token, 0.0
    for known in VOCABULARY:
        if abs(len(known) - len(token)) > 3:
            continue
        if len(known) >= 5 and (token.startswith(known) or known.startswith(token)):
            ratio = 0.9
        else:
            ratio = SequenceMatcher(None, token, known).ratio()
        if ratio > best_ratio:
            best, best_ratio = known, ratio
    return best if best_ratio >= 0.84 else token


UNIVERSITY_WORDS = ("jaamacad", "jamacad", "jaamac", "jamac", "university", "citycot", "universit")


def _is_university_word(token):
    """Every question here is about the university, so the word itself (and its
    misspellings: "jmacada", "jamacada", "univercity") tells us nothing."""
    return any(token[0] == w[0] and SequenceMatcher(None, token[:len(w) + 2], w).ratio() >= 0.75
               for w in UNIVERSITY_WORDS)


def query_tokens(raw_message):
    """The meaningful, vocabulary-mapped words of a student's question."""
    cleaned = strip_conversation_fillers(normalize_text(raw_message))
    query = [t for t in cleaned.split() if t not in STOPWORDS and len(t) > 1 and not _is_university_word(t)]
    return list(dict.fromkeys(_closest_known_token(t) for t in query))


def rank_faqs(raw_message, preferred_office=None):
    """Score every FAQ (roughly 0..1) against the student's question, best first.

    coverage: how much of the question's weighted words this FAQ knows about.
    closeness: how close the question is to the single best stored phrasing.
    """
    cleaned = strip_conversation_fillers(normalize_text(raw_message))
    query = query_tokens(raw_message)
    if not query:
        return []
    # Words the FAQs never use (typos, unrelated words) count little, so one
    # unknown word does not hide an otherwise clear question.
    weights = {t: TOKEN_IDF.get(t, UNKNOWN_WORD_WEIGHT) for t in query}
    total = sum(weights.values())
    query_set = set(query)
    padded = f" {cleaned} "
    semantic = semantic_matcher.semantic_scores(raw_message)
    raw_words = re.findall(r"[a-zA-Z]+", raw_message.lower())
    mentions_university = any(_is_university_word(normalize_text(word)) for word in raw_words)
    mentions_library = any(normalize_text(word) == "library" for word in raw_words)
    asks_hours = bool(re.search(
        r"\b(?:saacad\w*|saac\w*|waqti\w*|wakhti\w*|xil{1,2}i\w*|fur\w*|lafur\w*|open\w*|hour\w*|time\w*|shaqo\w*|working|lagal\w*)\b",
        raw_message.lower(),
    ))

    def weight(token):
        return weights.get(token) or TOKEN_IDF.get(token, DEFAULT_IDF)

    ranked = []
    for entry, doc in zip(FAQ_ENTRIES, FAQ_DOCS):
        matched = sum(w for t, w in weights.items() if t in doc["main"])
        matched += 0.4 * sum(w for t, w in weights.items() if t in doc["answer"])
        coverage = matched / total
        closeness = max(
            (sum(weight(t) for t in query_set & phrase) / sum(weight(t) for t in query_set | phrase)
             for phrase in doc["phrase_tokens"]),
            default=0.0,
        )
        score = 0.75 * coverage + 0.25 * closeness
        if any(f" {p} " in padded for p in doc["exact"]):
            score += 0.1
        meaning = semantic.get((entry["office"], entry["question"]))
        if meaning is not None:
            score = max(score, 0.5 * score + 0.5 * meaning / 0.6 * 0.75)
        if preferred_office and entry["office"] == preferred_office:
            score *= 1.1
        ranked.append({"score": score, "entry": entry, "doc": doc})
    ranked.sort(key=lambda item: item["score"], reverse=True)
    # Generic university opening-time questions refer to the university's
    # office hours. Do not let the semantically similar library-hours FAQ win
    # unless the student actually mentions the library.
    if mentions_university and asks_hours and not mentions_library:
        office_hours = next((item for item in ranked
                             if item["entry"]["office"] == "Reception / Public Relations"
                             and item["entry"]["question"].lstrip().startswith("92.")), None)
        if office_hours and ranked and ranked[0] is not office_hours:
            office_hours["score"] = ranked[0]["score"] + 0.15
            ranked.sort(key=lambda item: item["score"], reverse=True)
    return ranked


FAQ_BY_ID = {f"{e['office']}::{e['question']}": (e, d) for e, d in zip(FAQ_ENTRIES, FAQ_DOCS)}


def office_title(office_key, lang):
    info = OFFICES_DATA[office_key]
    return info["title_so"] if lang == "so" else info["title"]


def _html(text):
    return (text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace("\n", "<br>"))


@app.route('/')
def index():
    return render_template('chat.html', user='Visitor')

@app.route('/chat')
def chat():
    return render_template('chat.html', user='Visitor')

@app.route('/api/offices', methods=['GET'])
def get_offices():
    return jsonify(OFFICES_DATA)


# ---------------------------------------------------------------------------
# FAQs page: the same stored questions and answers, grouped by office, plus
# the questions students actually ask most (counted from answered chats).
# ---------------------------------------------------------------------------
FAQ_STATS_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "faq_stats.json")
_stats_lock = threading.Lock()


def _faq_id(entry):
    return f"{entry['office']}::{entry['question']}"


def _load_faq_stats():
    try:
        with open(FAQ_STATS_PATH, encoding="utf-8") as handle:
            data = json.load(handle)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


FAQ_STATS = _load_faq_stats()


def record_faq_hit(entry):
    """Count an answered question; the FAQs page lists the most asked ones."""
    key = _faq_id(entry)
    with _stats_lock:
        FAQ_STATS[key] = FAQ_STATS.get(key, 0) + 1
        try:
            with open(FAQ_STATS_PATH, "w", encoding="utf-8") as handle:
                json.dump(FAQ_STATS, handle, ensure_ascii=False, indent=2)
        except OSError:
            pass  # counting is a nice-to-have; never break a reply over it


# Shown as "popular" until real usage has been counted.
DEFAULT_POPULAR = [
    ("Finance Office", 0), ("Examination Office", 12), ("Registrar Office", 8),
    ("Academic Affairs / Dean's Office", 0), ("Library", 0), ("ICT Office", 2),
]


@app.route('/api/faqs', methods=['GET'])
def get_faqs():
    offices, by_id = [], {}
    for office_key, info in OFFICES_DATA.items():
        items = []
        for entry, doc in zip(FAQ_ENTRIES, FAQ_DOCS):
            if entry["office"] != office_key or not (entry["answer_so"] or entry["answer_en"]):
                continue
            item = {
                "id": _faq_id(entry),
                "q_so": doc["somali"], "q_en": doc["english"],
                "a_so": entry["answer_so"], "a_en": entry["answer_en"] or entry["answer_so"],
            }
            items.append(item)
            by_id[item["id"]] = item
        offices.append({"key": office_key, "title": info["title"], "title_so": info["title_so"],
                        "icon": info["icon"], "faqs": items})

    counted = sorted((k for k, n in FAQ_STATS.items() if n > 0 and k in by_id),
                     key=lambda k: FAQ_STATS[k], reverse=True)
    popular = counted[:6]
    if len(popular) < 6:
        for office_key, index in DEFAULT_POPULAR:
            office = next((o for o in offices if o["key"] == office_key), None)
            if office and index < len(office["faqs"]) and office["faqs"][index]["id"] not in popular:
                popular.append(office["faqs"][index]["id"])
            if len(popular) == 6:
                break
    return jsonify({"offices": offices, "popular": popular})

def _answer_reply(entry, lang):
    """The stored answer for one FAQ, in the student's language only."""
    title = office_title(entry["office"], lang)
    answer = entry["answer_so"] if lang == "so" else entry["answer_en"]
    if not answer.strip():
        return TEXT["no_answer"][lang].format(office=_html(title))
    record_faq_hit(entry)
    return _html(answer)


def _question_text(doc, lang):
    return doc["somali"] if lang == "so" else doc["english"]


def _context_reply(raw_message, lang, context):
    """Handle "haa", "ok", "2", "maya", "sidee?" using what the bot said last.

    Returns (reply_json, handled). The context comes from the browser and holds
    the suggested FAQ ids ("pending") and the last answered FAQ id ("last").
    """
    short = _short_reply(raw_message)
    pending = [i for i in context.get("pending", []) if i in FAQ_BY_ID][:3]
    last = context.get("last") if context.get("last") in FAQ_BY_ID else None

    if _is_suggestion_prompt(raw_message):
        if pending:
            return {"reply": TEXT["choose_number"][lang], "context": {"pending": pending, "lang": lang}}, True
        return {"reply": TEXT["clarify_topic"][lang], "context": {"lang": lang}}, True

    if pending:
        choice = ORDINALS.get(short)
        if choice is not None:
            if choice < len(pending):
                entry, _ = FAQ_BY_ID[pending[choice]]
                return {"reply": _answer_reply(entry, lang), "context": {"last": pending[choice], "lang": lang}}, True
            return {"reply": TEXT["choose_number"][lang], "context": {"pending": pending, "lang": lang}}, True
        if short in YES_REPLIES:
            return {"reply": TEXT["choose_number"][lang], "context": {"pending": pending, "lang": lang}}, True
        if short in NO_REPLIES:
            return {"reply": TEXT["rephrase"][lang], "context": {"lang": lang}}, True

    if short in FOLLOW_UP_REPLIES and last:
        entry, _ = FAQ_BY_ID[last]
        title = _html(office_title(entry["office"], lang))
        return {"reply": TEXT["follow_up"][lang].format(office=title), "context": {"last": last, "lang": lang}}, True
    if short in ACK_REPLIES:
        return {"reply": TEXT["ack"][lang], "context": {"last": last, "lang": lang}}, True
    if short in YES_REPLIES:
        return {"reply": TEXT["yes_nothing"][lang], "context": {"lang": lang}}, True
    if short in NO_REPLIES:
        return {"reply": TEXT["rephrase"][lang], "context": {"lang": lang}}, True
    return None, False


@app.route('/api/ask', methods=['POST'])
def ask():
    data = request.get_json(silent=True) or {}
    raw_message = data.get('message')
    hint = str(data.get('lang') or '').strip().lower()
    context = data.get('context') if isinstance(data.get('context'), dict) else {}
    selected_office = str(data.get('office') or '').strip()
    if selected_office not in OFFICES_DATA:
        selected_office = None
    if not isinstance(raw_message, str) or not raw_message.strip():
        lang = hint if hint in ("so", "en") else "so"
        if selected_office:
            return jsonify({"reply": f"<b>[{office_title(selected_office, lang)}]</b><br>{TEXT['ask_office'][lang]}"})
        return jsonify({"reply": TEXT["empty"][lang]}), 400

    raw_message = raw_message.strip()
    # Short words like "ok" carry no language; keep the conversation's language.
    lang = detect_language(raw_message, context.get("lang") if context.get("lang") in ("so", "en") else hint)

    handled_reply, handled = _context_reply(raw_message, lang, context)
    if handled:
        return jsonify(handled_reply)

    chat_reply = conversational_reply(raw_message, lang)
    if chat_reply:
        return jsonify({"reply": chat_reply, "context": {"lang": lang}})

    ranked = rank_faqs(raw_message, selected_office)
    tokens = query_tokens(raw_message)
    known = [t for t in tokens if t in TOKEN_IDF]
    mostly_unknown = len(known) <= 1 and len(tokens) > len(known)
    if not known:
        return jsonify({"reply": TEXT["clarify_topic"][lang], "context": {"lang": lang}})

    top = ranked[0] if ranked else None
    runner_up = ranked[1]["score"] if len(ranked) > 1 else 0.0
    lead = (top["score"] - runner_up) if top else 0.0
    # Answer when the best FAQ covers most of the question's meaningful words
    # and is clearly ahead of the next one; otherwise offer the closest questions.
    # A one-word question ("card", "portal") fits many FAQs, so it needs a
    # clearer lead; otherwise the student picks from numbered suggestions.
    # Only one word the FAQs know: a short message ("card"), or one known word
    # next to unknown ones ("magaca madaxweynaha"). Ask instead of guessing.
    one_word = len(known) <= 1 and len(raw_message.split()) <= 2
    confident = top is not None and not mostly_unknown and top["score"] >= CONFIDENT_SCORE and (
        lead >= (ONE_WORD_LEAD if one_word else CLEAR_LEAD)
        or (not one_word and top["score"] >= STRONG_SCORE)
    )
    if not confident:
        reply = TEXT["not_sure"][lang]
        suggestions = [item for item in ranked[:3] if item["score"] >= SUGGEST_SCORE]
        if not suggestions:
            return jsonify({"reply": reply, "context": {"lang": lang}})
        ids = [_faq_id(item["entry"]) for item in suggestions]
        # The options themselves are shown as numbered buttons under the message.
        reply = TEXT["did_you_mean"][lang]
        return jsonify({
            "reply": reply,
            "suggestions": [{"id": i, "text": _question_text(item["doc"], lang)} for i, item in zip(ids, suggestions)],
            "context": {"pending": ids, "lang": lang},
        })

    entry = top["entry"]
    return jsonify({"reply": _answer_reply(entry, lang), "context": {"last": _faq_id(entry), "lang": lang}})


# Thresholds for rank_faqs scores (share of the question's weighted words matched).
CONFIDENT_SCORE = 0.50
STRONG_SCORE = 0.80
CLEAR_LEAD = 0.06
ONE_WORD_LEAD = 0.10
SUGGEST_SCORE = 0.45

# Load the meaning model in the background; until it is ready (or if it cannot
# load) the keyword matching above keeps answering on its own.
semantic_matcher.warm_up_in_background(OFFICES_DATA, FAQ_SEMANTIC_PHRASES_BY_OFFICE)

if __name__ == '__main__':
    app.run(debug=os.environ.get("CITYCOT_DEBUG", "0").lower() in {"1", "true", "yes"}, port=5000)
