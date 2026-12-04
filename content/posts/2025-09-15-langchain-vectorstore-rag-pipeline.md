---
title: "LangChain VectorStore와 RAG 파이프라인 구현 (FAISS + LCEL)"
date: 2025-09-15T10:00:00+09:00
weight: 2
description: "문서 분할(RecursiveCharacterTextSplitter), GoogleGenerativeAIEmbeddings 기반 FAISS 벡터 색인 구축, RunnablePassthrough를 활용한 LCEL RAG 체인 정리."
tags: ["LangChain", "RAG", "FAISS", "Embedding", "Retriever"]
series: ["LangChain & RAG 파이프라인"]
---

`Langchain_LLM` 저장소의 `05_vectorstore`와 `06_rag_implementation` 실습 코드를 통합 정리한 문서다. 문서를 청크로 분할해 임베딩 벡터로 적재한 뒤, 질의와 유사한 문맥을 검색해 LLM 답변을 근거 기반으로 제한하는 RAG(Retrieval-Augmented Generation) 파이프라인을 다룬다.

## 1. 문서 분할과 FAISS VectorStore (`05_vectorstore`)

LLM의 컨텍스트 길이 제약을 고려해 `RecursiveCharacterTextSplitter`로 문서를 일정 길이(`chunk_size`)와 중첩(`chunk_overlap`) 단위로 분할한다. 분할된 청크는 임베딩 모델(`models/embedding-001`)을 거쳐 FAISS 벡터 인덱스에 저장한다.

```python
from langchain_community.document_loaders import TextLoader
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_google_genai import GoogleGenerativeAIEmbeddings
from langchain_community.vectorstores import FAISS

embeddings = GoogleGenerativeAIEmbeddings(model="models/embedding-001")

# 1) 문서 로드 및 청크 분할
loader = TextLoader("rag_document.txt", encoding="utf-8")
documents = loader.load()

text_splitter = RecursiveCharacterTextSplitter(
    chunk_size=100,
    chunk_overlap=20,
)
split_documents = text_splitter.split_documents(documents)

# 2) FAISS 인덱스 생성 및 유사도 검색
vector_db = FAISS.from_documents(split_documents, embeddings)
search_results = vector_db.similarity_search("머신러닝 정의", k=2)

for idx, doc in enumerate(search_results, start=1):
    print(f"[{idx}] {doc.page_content}")
```

### 청킹 파라미터 설정 기준

- `chunk_size`: 검색 단위 세밀도와 문맥 보존 사이의 균형점. 너무 작으면 문맥이 끊기고, 너무 크면 관련 없는 정보가 함께 주입된다.
- `chunk_overlap`: 청크 경계에서 문장·핵심 키워드가 절단되는 현상을 완화하기 위한 중첩 구간. 일반적으로 `chunk_size`의 10~20% 수준을 사용한다.

---

## 2. LCEL 기반 RAG 파이프라인 (`06_rag_implementation`)

검색기(`Retriever`)와 프롬프트, LLM을 LCEL로 연결하면 사용자 질의가 검색과 프롬프트 입력 두 경로로 동시에 전달된다.

```text
User Query
   ├──▶ FAISS Retriever ──▶ {context} ──┐
   └──▶ RunnablePassthrough ──▶ {question} ┼──▶ ChatPromptTemplate ──▶ LLM ──▶ StrOutputParser
```

구현에서는 문서 외부 추측을 차단하는 시스템 지시를 프롬프트에 명시한다.

```python
import os
from dotenv import load_dotenv
from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser
from langchain_core.runnables import RunnablePassthrough
from langchain_community.document_loaders import TextLoader
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_community.vectorstores import FAISS

load_dotenv()

llm = ChatGoogleGenerativeAI(
    model="gemini-1.5-flash",
    temperature=0.1,
    google_api_key=os.getenv("GOOGLE_API_KEY"),
)
embeddings = GoogleGenerativeAIEmbeddings(model="models/embedding-001")

loader = TextLoader("rag_document.txt", encoding="utf-8")
documents = loader.load()
text_splitter = RecursiveCharacterTextSplitter(chunk_size=200, chunk_overlap=40)
split_documents = text_splitter.split_documents(documents)

vector_db = FAISS.from_documents(split_documents, embeddings)
retriever = vector_db.as_retriever()

template = """주어진 문서를 바탕으로 사용자의 질문에 답변한다.
문서의 내용을 벗어나는 답변은 생성하지 않는다.

[문서]
{context}

[질문]
{question}

[답변]
"""
prompt = ChatPromptTemplate.from_template(template)

rag_chain = (
    {"context": retriever, "question": RunnablePassthrough()}
    | prompt
    | llm
    | StrOutputParser()
)

answer = rag_chain.invoke("SaaS 정의를 문서 내용 기준으로 요약하라.")
print(answer)
```

---

## 3. 정리

- `similarity_search`는 단순 상위 `k`개 `Document` 조회에, `vector_db.as_retriever()`는 LCEL 체인 결합에 사용한다.
- `RunnablePassthrough()`를 활용하면 입력 문자열을 별도 딕셔너리 변환 코드 없이 `{question}` 키로 통과시키면서 동시에 `retriever`의 입력으로 전달할 수 있다.
- 생성 단계 `temperature`를 낮게(`0.1`) 설정하고 프롬프트에 범위 제한 규칙을 명시해 환각(Hallucination) 가능성을 낮춘다.
