"""
schemas/assistant.py
--------------------
The home-page assistant's request: the visible conversation, oldest first, ending with the
visitor's question. The browser keeps the conversation; the server stores none of it.
"""

from typing import Literal

from pydantic import BaseModel, Field, field_validator

MAX_TURNS = 12
MAX_QUESTION = 1000


class AssistantTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class AssistantRequest(BaseModel):
    messages: list[AssistantTurn] = Field(min_length=1, max_length=MAX_TURNS)

    @field_validator("messages")
    @classmethod
    def ends_with_a_question(cls, turns: list[AssistantTurn]) -> list[AssistantTurn]:
        question = turns[-1]
        if question.role != "user" or not question.content.strip():
            raise ValueError("The conversation must end with a question.")
        if len(question.content) > MAX_QUESTION:
            raise ValueError(f"Questions are limited to {MAX_QUESTION} characters.")
        return turns
