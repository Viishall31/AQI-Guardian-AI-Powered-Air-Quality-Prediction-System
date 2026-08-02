import hashlib
import math
import os
import re
from pathlib import Path

import pandas as pd
from anthropic import Anthropic
from chromadb import PersistentClient
from dotenv import load_dotenv

from aqi_calculator import calculate_aqi

load_dotenv(Path(__file__).resolve().parent / ".env")

DB_PATH = Path(__file__).resolve().parent / "chroma_db"
CSV_PATH = Path(__file__).resolve().parent / "visakhapatnam_cpcb_data.csv"
COLLECTION_NAME = "aqi_history"


class LocalAQIEmbeddingFunction:
    """A deterministic local embedding that avoids external model downloads."""

    def __call__(self, input):
        vectors = []
        for text in input:
            tokens = re.findall(r"[a-zA-Z0-9]+", str(text).lower())
            vector = [0.0] * 64
            # Keep values stable and semantically meaningful for short AQI summaries.
            for token in tokens:
                digest = hashlib.sha1(token.encode("utf-8")).hexdigest()
                index = int(digest, 16) % len(vector)
                vector[index] += 1.0
            norm = math.sqrt(sum(value * value for value in vector))
            if norm > 0:
                vector = [value / norm for value in vector]
            vectors.append(vector)
        return vectors


def _ensure_collection():
    client = PersistentClient(path=str(DB_PATH))
    collection = client.get_or_create_collection(
        name=COLLECTION_NAME,
        embedding_function=LocalAQIEmbeddingFunction(),
    )
    return client, collection


def _daily_summary_rows(csv_path=CSV_PATH):
    if not csv_path.exists():
        raise FileNotFoundError(f"AQI history file not found: {csv_path}")

    df = pd.read_csv(csv_path)
    if df.empty:
        return []

    pollutant_cols = ["pm25", "pm10", "no2", "so2", "co", "o3", "nh3"]
    dates = pd.date_range(start="2024-01-01", periods=len(df), freq="D")
    df = df.copy()
    df["date"] = dates.strftime("%Y-%m-%d")
    records = []

    for _, row in df.iterrows():
        readings = {col: float(row[col]) for col in pollutant_cols if pd.notna(row.get(col))}
        if not readings:
            continue
        result = calculate_aqi(readings)
        dominant = result["dominant_pollutant"]
        records.append({
            "date": row["date"],
            "aqi": round(float(result["aqi"]), 1),
            "category": result["category"],
            "dominant_pollutant": dominant,
            "pm25": round(float(row.get("pm25", 0.0)), 2),
            "pm10": round(float(row.get("pm10", 0.0)), 2),
            "no2": round(float(row.get("no2", 0.0)), 2),
            "so2": round(float(row.get("so2", 0.0)), 2),
            "co": round(float(row.get("co", 0.0)), 2),
            "o3": round(float(row.get("o3", 0.0)), 2),
            "nh3": round(float(row.get("nh3", 0.0)), 2),
            "temperature": round(float(row.get("temperature", 0.0)), 2),
            "humidity": round(float(row.get("humidity", 0.0)), 2),
            "wind_speed": round(float(row.get("wind_speed", 0.0)), 2),
        })

    return records


def build_vector_store(csv_path=CSV_PATH):
    """Populate ChromaDB with daily AQI summary documents."""
    records = _daily_summary_rows(csv_path)
    if not records:
        raise ValueError("No AQI history records were found to build the vector store.")

    client = PersistentClient(path=str(DB_PATH))
    # delete and recreate to keep the index fresh.
    try:
        client.delete_collection(name=COLLECTION_NAME)
    except Exception:
        pass

    collection = client.get_or_create_collection(
        name=COLLECTION_NAME,
        embedding_function=LocalAQIEmbeddingFunction(),
    )

    docs = []
    metas = []
    ids = []
    for idx, record in enumerate(records):
        text = (
            f"Date: {record['date']}. "
            f"AQI: {record['aqi']}. Category: {record['category']}. "
            f"Dominant pollutant: {record['dominant_pollutant']}. "
            f"PM2.5: {record['pm25']} µg/m³; PM10: {record['pm10']} µg/m³; "
            f"NO2: {record['no2']} µg/m³; SO2: {record['so2']} µg/m³; "
            f"CO: {record['co']} mg/m³; O3: {record['o3']} µg/m³; NH3: {record['nh3']} µg/m³; "
            f"Temperature: {record['temperature']}°C; Humidity: {record['humidity']}%; "
            f"Wind speed: {record['wind_speed']} m/s."
        )
        docs.append(text)
        metas.append({
            "date": record["date"],
            "aqi": str(record["aqi"]),
            "category": record["category"],
            "dominant_pollutant": record["dominant_pollutant"],
        })
        ids.append(f"record-{idx}")

    batch_size = 2000
    for start in range(0, len(docs), batch_size):
        end = start + batch_size
        collection.add(documents=docs[start:end], metadatas=metas[start:end], ids=ids[start:end])
    return len(records)


def answer_question(user_query):
    """Retrieve relevant historical AQI summaries and answer the user with Claude."""
    if not user_query or not str(user_query).strip():
        return "Please ask a question about the air quality history or trend."

    try:
        _, collection = _ensure_collection()
        count = collection.count()
        if count == 0:
            return (
                "The AQI history vector store is empty. Please run backend/build_vector_store.py "
                "to load the historical dataset before asking questions."
            )

        results = collection.query(
            query_texts=[user_query],
            n_results=5,
            include=["documents", "metadatas", "distances"],
        )
        hits = results.get("documents", [[]])[0]
        metadata = results.get("metadatas", [[]])[0]
        context = []
        for doc, meta in zip(hits, metadata):
            context.append(
                f"Date: {meta.get('date', 'unknown')}; AQI: {meta.get('aqi', 'n/a')}; "
                f"Category: {meta.get('category', 'n/a')}; Dominant pollutant: {meta.get('dominant_pollutant', 'n/a')}. "
                f"Context: {doc}"
            )
        context_text = "\n".join(context)
        api_key = os.getenv("ANTHROPIC_API_KEY")
        if not api_key:
            return (
                "Anthropic API key is not configured, so I cannot answer questions with the AI layer. "
                "Please set ANTHROPIC_API_KEY in backend/.env."
            )

        client = Anthropic(api_key=api_key)
        response = client.messages.create(
            model="claude-3-haiku-20240307",
            max_tokens=300,
            temperature=0.2,
            system=(
                "You are a helpful AQI analyst. Use the historical context below to answer the user's question. "
                "If the data does not prove an answer, say so clearly and keep the answer grounded in the retrieved records."
            ),
            messages=[{
                "role": "user",
                "content": f"User question: {user_query}\n\nRelevant historical context:\n{context_text}",
            }],
        )
        text = "".join(block.text for block in response.content if getattr(block, "type", None) == "text")
        if text:
            return text.strip()
        return "I couldn't produce a clean answer from the historical AQI records."
    except Exception as exc:
        return (
            "I couldn't access the historical AQI records or Claude service right now. "
            f"Details: {exc}"
        )


if __name__ == "__main__":
    count = build_vector_store()
    print(f"Built AQI vector store with {count} daily summary records.")
