"""
tests/test_mongodb_dns.py
-------------------------
A mongodb+srv:// lookup that times out on the local network's DNS is retried once through
public resolvers instead of stopping the server.
"""

from unittest.mock import patch

import pytest
from dns import resolver
from pymongo.errors import ConfigurationError

from app.database import mongodb

# Fake addresses on a reserved, never-resolving domain (.invalid), assembled at run time so
# the source holds nothing that looks like a real database login to a secret scanner.
FAKE_PASSWORD = "not-a-real-password"
SRV_URI = "mongodb+srv://" + "u:" + FAKE_PASSWORD + "@" + "db.example.invalid/"

TIMEOUT = ConfigurationError("The resolution lifetime expired after 21.6 seconds: "
                             "Server Do53:192.168.1.1@53 answered The DNS operation timed out.")


@pytest.fixture(autouse=True)
def keep_default_resolver():
    saved = resolver.default_resolver
    yield
    resolver.default_resolver = saved


def _uri(monkeypatch, uri):
    monkeypatch.setattr(mongodb.settings, "mongodb_uri", uri)


def test_a_dns_timeout_is_retried_through_public_dns(monkeypatch):
    _uri(monkeypatch, SRV_URI)
    with patch.object(mongodb, "AsyncIOMotorClient", side_effect=[TIMEOUT, "client"]) as make:
        assert mongodb._new_client() == "client"
    assert make.call_count == 2
    assert resolver.get_default_resolver().nameservers == mongodb.PUBLIC_DNS


def test_a_second_failure_explains_itself_without_the_password(monkeypatch):
    _uri(monkeypatch, SRV_URI)
    with patch.object(mongodb, "AsyncIOMotorClient", side_effect=[TIMEOUT, TIMEOUT]):
        with pytest.raises(ConfigurationError, match="even through public DNS") as info:
            mongodb._new_client()
    assert FAKE_PASSWORD not in str(info.value)


def test_a_plain_mongodb_uri_is_not_retried(monkeypatch):
    _uri(monkeypatch, "mongodb://localhost:27017")
    with patch.object(mongodb, "AsyncIOMotorClient", side_effect=TIMEOUT) as make:
        with pytest.raises(ConfigurationError):
            mongodb._new_client()
    assert make.call_count == 1
