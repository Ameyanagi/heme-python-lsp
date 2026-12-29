class Greeter:
    """Build a greeting."""

    def welcome(self, name: str) -> str:
        """Say hello to one person."""
        return greet(name)


def greet(name: str) -> str:
    """Return a friendly message."""
    return f"Hello, {name}!"


message = "🚀"; greet("Ada")
# A comment mentioning greet("Ada") is not a call.
