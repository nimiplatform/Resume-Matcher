from app.llm import _strip_thinking_tags


class TestStripThinkingTags:
    def test_strips_closed_block(self):
        assert (
            _strip_thinking_tags("<think>weighing options</think>final answer")
            == "final answer"
        )

    def test_strips_multiline_block(self):
        content = "<think>\nline 1\nline 2\n</think>\nthe answer"
        assert _strip_thinking_tags(content) == "the answer"

    def test_strips_unclosed_block(self):
        # Model still "thinking" at the token limit — drop the trailing tag.
        assert _strip_thinking_tags("<think>still reasoning with no close") == ""

    def test_no_tags_unchanged(self):
        assert _strip_thinking_tags("plain output") == "plain output"
