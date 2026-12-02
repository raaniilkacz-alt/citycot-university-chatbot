"""Semantic (meaning-based) FAQ matching for the CityCot chatbot.

The model never writes answers. It only measures how close a student's
question is in *meaning* to each stored FAQ question, so the chatbot can
return the university's original, unchanged answer.

If sentence-transformers is not installed (or the model cannot be loaded),
every function here degrades gracefully and the app falls back to the
existing keyword/fuzzy matching.
"""
import os
import re
import threading

MODEL_NAME = "paraphrase-multilingual-MiniLM-L12-v2"
# The model is read from this project folder only (see models/README.txt).
LOCAL_MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", MODEL_NAME)
MODEL_WEIGHTS_SIZE = 470641600  # bytes of model.safetensors when fully downloaded

_lock = threading.Lock()
_model = None
_load_failed = False
_index = None  # (embeddings matrix, [faq_id per row])


def _clean_question(question):
    """Remove numbering like "SU'AALKA 1:" / "Su'aasha 14 [Diiwaangelinta]:"."""
    text = re.sub(r"^\s*su[’']?aa?(?:lka|sha|l)\s*\d+\s*(?:\[[^\]]*\])?\s*:\s*", "", question, flags=re.I)
    return text.replace("•", " ").strip()


def _texts_for_faq(question, keyword_phrases):
    """All the phrasings that represent one FAQ (Somali, English, keywords)."""
    cleaned = _clean_question(question)
    texts = [cleaned]
    # Bilingual titles: "Somali question? (English question?)" -> encode each half too.
    english = re.findall(r"\(([^()]{12,})\)", cleaned)
    somali = re.sub(r"\([^()]*\)", " ", cleaned).strip()
    texts.extend(english)
    if somali and somali != cleaned:
        texts.append(somali)
    texts.extend(keyword_phrases)
    return [t for t in dict.fromkeys(t.strip() for t in texts) if t]


def _model_is_complete():
    """True when the local copy (models/<MODEL_NAME>) has fully downloaded."""
    weights = os.path.join(LOCAL_MODEL_DIR, "model.safetensors")
    return os.path.isfile(weights) and os.path.getsize(weights) == MODEL_WEIGHTS_SIZE


def _get_model():
    global _model, _load_failed
    if _model is not None or _load_failed:
        return _model
    with _lock:
        if _model is None and not _load_failed:
            if not _model_is_complete():
                # Never download at startup: the connection is too slow and the
                # partial download was blocking nothing but wasting bandwidth.
                _load_failed = True
                print("[semantic_matcher] Local model not complete yet; using keyword matching only.")
                return None
            try:
                from sentence_transformers import SentenceTransformer
                _model = SentenceTransformer(LOCAL_MODEL_DIR, device="cpu", local_files_only=True)
            except Exception as exc:  # library missing, no internet on first run, etc.
                _load_failed = True
                print(f"[semantic_matcher] Semantic matching disabled: {exc}")
    return _model


def build_index(offices_data, keywords_by_office):
    """Encode every FAQ phrasing once; reused for every student question."""
    global _index
    model = _get_model()
    if model is None:
        return False
    texts, owners = [], []
    for office_key, office_info in offices_data.items():
        office_keywords = keywords_by_office.get(office_key, {})
        for question in office_info["faqs"]:
            for text in _texts_for_faq(question, office_keywords.get(question, ())):
                texts.append(text)
                owners.append((office_key, question))
    embeddings = model.encode(texts, normalize_embeddings=True, convert_to_numpy=True)
    _index = (embeddings, owners)
    return True


def is_available():
    return _index is not None


def semantic_scores(message):
    """Return {(office, question): cosine similarity} for every FAQ."""
    if _index is None:
        return {}
    embeddings, owners = _index
    try:
        query = _get_model().encode([message], normalize_embeddings=True, convert_to_numpy=True)[0]
        similarities = embeddings @ query
    except Exception as exc:  # never let the model break a reply; keyword matching takes over
        print(f"[semantic_matcher] Falling back to keyword matching: {exc}")
        return {}
    best = {}
    for owner, score in zip(owners, similarities):
        score = float(score)
        if score > best.get(owner, -1.0):
            best[owner] = score
    return best


def warm_up_in_background(offices_data, keywords_by_office):
    """Load the model at startup without blocking the Flask server."""
    def _run():
        build_index(offices_data, keywords_by_office)
        if is_available():
            print("[semantic_matcher] Semantic FAQ index ready.")
    threading.Thread(target=_run, daemon=True).start()

