"""Built-in free sources. Each is a Source plug; a host may add its own (database
tables, paid feeds) next to these. See docs/NEWS_ENGINE.md §7."""

from news_engine.sources.bse import BseAnnouncements
from news_engine.sources.indices import IpoLockins, NiftyIndexChanges
from news_engine.sources.nse import NseAnnouncements, NseSurveillance
from news_engine.sources.rss import BingNews, GoogleNews, GovReleases, PublisherNews, SebiOrders

__all__ = ["BingNews", "BseAnnouncements", "IpoLockins", "NiftyIndexChanges", "GoogleNews", "GovReleases", "NseAnnouncements", "NseSurveillance", "PublisherNews", "SebiOrders"]
