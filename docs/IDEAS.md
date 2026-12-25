# Ideas

Features that would make Trend Discover better to use, ranked by how much they help against
how much work they are. Each one starts from something the app cannot do today.

Size: **S** is one screen or one job, **M** touches data, API and UI, **L** needs outside
accounts or several parts.

## Done on `claude/quality-of-life`

| Feature | Problem it solves |
|---|---|
| Your writing style | Drafts never sounded like the author |
| Version history | Every save was stored, but nothing could show or restore one |
| Warning when a program is not running | Posts silently never arrived |
| Undo removing a trend | The API could restore trends, the app could not |
| Search everything with ⌘K | It only found pages, and trend search missed partial and short words |
| `php artisan dev` | Starting the app took four terminals |

## Next, in this order

| # | Feature | Today | Size |
|---|---|---|---|
| 1 | **Write from your own idea or a link.** Paste a thought or an article and get a researched draft | Every post must come from a collected trend | M |
| 2 | **Manage feeds and focus topics in Settings.** Add an RSS feed or YouTube channel, choose your topics | Feeds are in a seeder and topics in `config/trending.php` | M |
| 3 | **Content calendar.** Give each ready post a day, see the week, spot gaps | Ready posts have no date | M |
| 4 | **Tell me when a post is ready.** Email, Telegram or desktop notification | You have to open the app to find out | S |
| 5 | **Bulk actions in the Library.** Archive, delete or change status for several posts | One at a time | S |

## Later

| Feature | Why it might be worth it | Size |
|---|---|---|
| **Results.** Enter views and reactions after posting, and see which styles and topics work | The only way to know what to write more of. Needs a few weeks of posts first | M |
| **Repeat check.** Warn when a draft is close to something you already posted | Matters once the archive grows | M |
| **Carousel export.** Turn a post into a PDF with one point per page | A format LinkedIn supports that the app cannot make | M |
| **Other languages.** Write posts in Bangla, for example | The quality rules are tuned for English and need testing first | M |
| **Publish approved posts to LinkedIn** | Saves the copy and paste. Needs a LinkedIn developer app and a connected account | L |
| **Backup and export.** Download all posts, versions and settings | Everything lives in one local database | S |

## Not planned

- **Publishing without approval.** The quality score cannot check facts, and a wrong post goes
  out under your name.
