# CityCot University Chatbot

## Run locally

Install the packages from `requirements.txt`, then start the Flask app with
`python app.py`. The local server uses `http://127.0.0.1:5000`.

## Public access

The chatbot is open to visitors. No email or password is required because it
provides general university information. Chat history and preferences are kept
in the visitor's browser; the app does not create student accounts.

## FAQ content

FAQ questions and answers are stored in `faq_database.json`. The chatbot returns
those stored answers and uses the local multilingual model when available; it
can fall back to keyword matching.

The first model/index warm-up can take about a minute on CPU. Until the console
prints `[semantic_matcher] Semantic FAQ index ready.`, questions are answered
using keyword matching. Somali and English are both supported by the multilingual
model.

## Voice interaction

In the chat, use the microphone button to dictate a question. Replies remain
text, so only the student speaks. Voice input follows the selected language and
depends on browser speech-recognition support and microphone permission; it may
require HTTPS when deployed. Typed chat remains available when voice input is
unsupported.
