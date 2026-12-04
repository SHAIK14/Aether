"""News engine: turns filings, data feeds and headlines into scored events and
stories, measures what each kind of event has done to prices, and keeps a calendar,
an earnings chain and a promise tracker. See docs/NEWS_ENGINE.md.

The core never imports the host application: everything it needs comes through the
plugs in news_engine.plugs. Remove the host's plug package and the engine is gone;
copy this folder elsewhere and it works with new plugs.
"""

from news_engine.model import Batch, Event, Item, Link, RawItem, Story
from news_engine.pipeline import Engine, StoryIndex
from news_engine.plugs import Entity

VERSION = "1.0"

__all__ = ["VERSION", "Batch", "Engine", "Entity", "Event", "Item", "Link", "RawItem", "Story", "StoryIndex"]
