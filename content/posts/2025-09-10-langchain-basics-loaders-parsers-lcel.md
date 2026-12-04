---
title: "LangChain 기초: Document Loader, Output Parser, LCEL과 LangServe 구성"
date: 2025-09-10T10:00:00+09:00
weight: 1
description: "LangChain 기반 LLM 애플리케이션 개발을 위한 문서 로딩, 구조화 출력 파싱, LCEL 체인 및 대화 메모리, FastAPI/LangServe 서빙 패턴 정리."
tags: ["LangChain", "LCEL", "OutputParser", "LangServe", "FastAPI"]
series: ["LangChain & RAG 파이프라인"]
---

`Langchain_LLM` 실습 저장소의 `01_document_loader`부터 `04_langserve_langsmith`까지의 핵심 코드를 정리한 문서다. 비정형 문서를 적재해 파싱하고, LCEL(LangChain Expression Language)로 체인을 조립한 뒤, FastAPI 기반 LangServe 엔드포인트로 노출하는 흐름을 다룬다.

## 1. 환경 구성 및 의존성

실습 코드는 Google Gemini(`gemini-1.5-flash`), LangChain 코어 패키지, FastAPI/LangServe, FAISS를 기준으로 구성한다. API 키는 소스 코드에 하드코딩하지 않고 환경변수로 주입한다.

```text
langchain
langchain-google-genai
python-dotenv
fastapi
uvicorn
langserve
pydantic
beautifulsoup4
pypdf
faiss-cpu
langchain-community
openai
```

---

## 2. Document Loader (`01_document_loader`)

외부 텍스트, PDF, 웹 페이지, 디렉터리 내 파일 묶음을 일관된 `Document(page_content, metadata)` 객체 리스트로 적재하는 단계다.

| 로더 클래스 | 대상 소스 | 주요 옵션 및 특징 |
| :--- | :--- | :--- |
| `TextLoader` | 단일 텍스트 파일 | `encoding='utf-8'` 명시로 한글 인코딩 오류 방지 |
| `PyPDFLoader` | PDF 문서 | 페이지 단위로 `Document` 분할 적재 |
| `WebBaseLoader` | 웹 페이지 URL | `beautifulsoup4` 기반으로 본문 텍스트 추출 |
| `DirectoryLoader` | 폴더 내 다수 파일 | `glob='*.txt'`, `loader_cls=TextLoader` 지정 가능 |

```python
import os
from dotenv import load_dotenv
from langchain_community.document_loaders import (
    TextLoader,
    PyPDFLoader,
    WebBaseLoader,
    DirectoryLoader,
)

load_dotenv()

# 1) 텍스트 파일 로드
text_loader = TextLoader("history.txt", encoding="utf-8")
text_documents = text_loader.load()

# 2) PDF 파일 로드 (페이지별 Document 반환)
pdf_loader = PyPDFLoader("sample.pdf")
pdf_documents = pdf_loader.load()

# 3) 웹 페이지 로드
web_loader = WebBaseLoader("https://example.com/article")
web_documents = web_loader.load()

# 4) 디렉터리 내 특정 확장자 일괄 로드
dir_loader = DirectoryLoader(path="./", glob="*.txt", loader_cls=TextLoader)
dir_documents = dir_loader.load()
```

---

## 3. Output Parser (`02_parsers`)

LLM의 자유 형식 문자열 응답을 리스트나 JSON/딕셔너리 구조로 변환하는 패턴이다. `get_format_instructions()`를 프롬프트의 `partial_variables`로 주입해 모델 출력 형식을 강제한다.

### 3.1 CommaSeparatedListOutputParser

쉼표로 구분된 출력 문자열을 Python `list[str]`로 파싱한다.

```python
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_core.prompts import PromptTemplate
from langchain_core.output_parsers import CommaSeparatedListOutputParser

llm = ChatGoogleGenerativeAI(
    model="gemini-1.5-flash",
    temperature=0,
    google_api_key=os.getenv("GOOGLE_API_KEY"),
)

comma_parser = CommaSeparatedListOutputParser()
prompt = PromptTemplate(
    template="List five {subject}.\n{format_instructions}",
    input_variables=["subject"],
    partial_variables={"format_instructions": comma_parser.get_format_instructions()},
)

chain = prompt | llm | comma_parser
result = chain.invoke({"subject": "프로그래밍 언어"})
```

### 3.2 JsonOutputParser + Pydantic

`BaseModel` 스키마를 정의해 중첩 필드가 있는 JSON 응답을 생성·파싱한다.

```python
from typing import List
from pydantic import BaseModel, Field
from langchain_core.output_parsers import JsonOutputParser

class Recipe(BaseModel):
    name: str = Field(description="요리 이름")
    ingredients: List[str] = Field(description="요리에 필요한 재료 리스트")
    steps: List[str] = Field(description="요리 순서 리스트")

json_parser = JsonOutputParser(pydantic_object=Recipe)
prompt = PromptTemplate(
    template="Answer the user query.\n{format_instructions}\n{query}\n",
    input_variables=["query"],
    partial_variables={"format_instructions": json_parser.get_format_instructions()},
)

chain = prompt | llm | json_parser
result = chain.invoke({"query": "김치찌개 레시피"})
```

### 3.3 StructuredOutputParser

별도 Pydantic 모델 대신 `ResponseSchema` 목록으로 간결하게 키-설명 쌍을 지정할 때 사용한다.

```python
from langchain_core.output_parsers import StructuredOutputParser, ResponseSchema

response_schemas = [
    ResponseSchema(name="answer", description="사용자의 질문에 대한 답변"),
    ResponseSchema(name="source", description="답변의 출처(예: 웹사이트, 책 이름 등)"),
]
structured_parser = StructuredOutputParser.from_response_schemas(response_schemas)
```

---

## 4. LCEL 체인, 메모리 및 실행 메서드 (`03_langchain_basics`)

LCEL은 파이프 연산자(`|`)로 프롬프트, 모델, 출력 파서를 선언적으로 연결한다.

1. **기본 LCEL 체인**: `ChatPromptTemplate | llm | StrOutputParser()` 구성
2. **대화 이력 유지**: `ConversationBufferMemory(memory_key="chat_history", input_key="user_input")`를 `LLMChain`에 연결해 직전 발화 맥락 유지
3. **실행 인터페이스 3종**:
   - `invoke(input)`: 단일 입력 동기 실행
   - `batch(inputs)`: 리스트 입력 병렬 처리
   - `stream(input)`: 생성 토큰 단위 실시간 스트리밍 출력

```python
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser

runnable_chain = (
    ChatPromptTemplate.from_template("{topic}에 대해 짧은 시를 작성하라.")
    | llm
    | StrOutputParser()
)

# 단일 실행
single_out = runnable_chain.invoke({"topic": "우주"})

# 배치 실행
batch_outs = runnable_chain.batch([{"topic": "바다"}, {"topic": "숲"}])

# 스트리밍 실행
for chunk in runnable_chain.stream({"topic": "노을"}):
    print(chunk, end="", flush=True)
```

---

## 5. LangServe 및 LangSmith 연동 (`04_langserve_langsmith`)

완성된 LCEL 체인을 FastAPI 애플리케이션에 마운트해 REST API 및 Playground UI로 배포하는 구성이다. LangSmith 추적은 `LANGCHAIN_TRACING_V2`, `LANGCHAIN_API_KEY`, `LANGCHAIN_PROJECT` 환경변수를 설정해 코드 수정 없이 활성화한다.

```python
import os
from fastapi import FastAPI
from langserve import add_routes
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser

app = FastAPI(
    title="LangChain-Edu-Server",
    version="1.0",
    description="LangChain 교육용 LangServe API 서버",
)

llm = ChatGoogleGenerativeAI(
    model="gemini-1.5-flash",
    google_api_key=os.getenv("GOOGLE_API_KEY"),
)

prompt = ChatPromptTemplate.from_template("{topic}에 대한 짧은 시를 작성하라.")
chain = prompt | llm | StrOutputParser()

add_routes(
    app,
    chain,
    path="/poem",
    playground_type="default",
    enable_feedback_endpoint=True,
    enable_public_trace_link_endpoint=True,
)
```

서버를 `uvicorn main:app --reload`로 실행하면 `/docs`에서 OpenAPI 문서를, `/poem/invoke`에서 체인 추론 엔드포인트를 즉시 호출할 수 있다.
