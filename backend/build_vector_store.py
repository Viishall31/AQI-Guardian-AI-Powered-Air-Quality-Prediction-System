from aqi_chatbot import build_vector_store


if __name__ == "__main__":
    count = build_vector_store()
    print(f"AQI vector store built with {count} historical records.")
