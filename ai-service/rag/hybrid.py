import re
from collections import Counter
from math import log

from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder


STOP = set("a an are and about be can could did do does for from has have how in is it me of on or should so than that the their them then there these they this those to was what when where which why will with would you".split())
CONTEXTUAL = re.compile(r"\b(it|that|this|those|they|them|same|above|previous)\b", re.I)
conversation = ChatPromptTemplate.from_messages([
    MessagesPlaceholder("history", n_messages=3),
    ("human", "{question}"),
])


def tokens(text):
    return [word for word in re.findall(r"[a-z0-9]+(?:[./-][a-z0-9]+)*", text.lower()) if word not in STOP]


def queries(question, history):
    messages = conversation.format_messages(question=question, history=[("human", item) for item in history])
    topics = []
    question_terms = set(tokens(question))
    for message in reversed(messages[:-1]):
        terms = [term for term in dict.fromkeys(tokens(message.content)) if term not in question_terms][:8]
        if terms:
            topics = terms
            break
    if not topics:
        focused_terms = tokens(question)
        if len(focused_terms) >= 2 and len(focused_terms) < len(question.split()):
            return [question, " ".join(focused_terms[:24])]
        return [question]
    if CONTEXTUAL.search(question) or len(question_terms) <= 2:
        contextual = f"{question} Topic: {' '.join(topics)}"[:2200]
        return [contextual, question]
    return [question]


def bm25(question, passages, limit):
    terms = set(tokens(question))
    if not passages or not terms:
        return []
    counts = {key: Counter(tokens(text)) for key, text in passages.items()}
    lengths = {key: sum(count.values()) for key, count in counts.items()}
    average = max(1, sum(lengths.values()) / len(lengths))
    frequencies = Counter(term for count in counts.values() for term in terms.intersection(count))
    idf = {term: log(1 + (len(counts) - frequency + .5) / (frequency + .5))
           for term, frequency in frequencies.items()}
    scores = {}
    for key, count in counts.items():
        normalization = 1.5 * (.25 + .75 * lengths[key] / average)
        scores[key] = sum(idf[term] * count[term] * 2.5 / (count[term] + normalization)
                          for term in terms.intersection(count))
    return [key for key in sorted(scores, key=scores.get, reverse=True)[:limit] if scores[key] > 0]


def fuse(*rankings):
    scores = Counter()
    for ranking in rankings:
        for index, key in enumerate(ranking, start=1):
            scores[key] += 1 / (60 + index)
    return [key for key, _ in scores.most_common()]
