# Product Requirements Document (PRD): Intentional Ventures (IV) Platform

## 1. Overview & Purpose

The **Intentional Ventures (IV) Platform** is a collaborative, modular web application designed to manage ventures, funding pools, community meetings, and shared organizational knowledge. Functionally nested within the broader **IS Web** ecosystem, the platform leverages shared infrastructure (such as user profiles, authentication, and network maps) while providing a dedicated, customizable workspace for IV members to coordinate projects, track financial flows, and build a transparent repository of collective intelligence.

---

## 2. Target Audience & User Roles

- **General IS Web Users:** Can view public-facing IV pages, high-level updates, and published stories/learnings.
- **IV Members ("IVers"):** Authenticated users flagged within the IS Web database as part of Intentional Ventures. They can view internal dashboards, participate in meetings, comment on proposals, and create/manage Funds or Ventures.
- **Fund / Venture Hosts & Co-Hosts:** Creators and managers of specific funding pools or projects who have edit permissions over their respective spaces.
- **Admins:** Privileged users with global edit access across pages, user permissions, invites, and platform-level configurations.

---

## 3. Core Architecture & Navigation

The platform is structured around a shared **IS Web** foundation with an **IV Portal** toggle/filter view:

- **IV Public Homepage:** A front-facing landing page explaining Intentional Ventures, showcasing published stories, and sharing public updates.
- **Customizable User Dashboard:** A personalized landing view featuring user-selected widgets, recent updates, and notifications.
- **IV "At-a-Glance" (Public Analytics & Treasury):** A high-level overview displaying active member counts, available funds, venture statuses, and treasury tracking.
- **Admin & System Panel:** Tools for managing user roles, sending invites, viewing system-level decision logs, and configuring global page templates.

---

## 4. Key Functional Domains

The application is divided into four primary, interconnected domains, supported by a Notion-like block/widget page editor:

### 4.1 Funds

- Create and manage dedicated funding pools with customizable descriptions, branding, and co-hosts.
- Track fund lifecycle stages (_Idea, Proposal, Active, Closed_).
- Display financial metrics (total available, allocated, spent, and remaining balances).
- Embed linked project cards, Kanban/update logs, and comment threads for applicants.

### 4.2 Ventures & Projects

- Create project spaces categorized by stage (_Idea, Proposal, Active/Funded, Closed_) and affiliation (_Internal IV_ vs. _External/Peripheral_).
- Support customizable Notion-style layouts with modular widgets (member lists, photo grids, links, polls/forms).
- Link directly to parent Funds, associated meetings, and automated network maps showing member participation.

### 4.3 Meetings & Shared Calendar

- Host single or recurring events on a shared calendar with visibility toggles (_Private to IV_ vs. _Public to IS Web_).
- Attach collaborative agendas, Miro board links, and shared note documents.
- **Decision Log Widget:** Record, tag, and surface key decisions across linked Funds and Ventures.
- Automated post-meeting pipeline for recordings, transcripts, and AI-generated summaries.

### 4.4 Learning Commons

- A centralized, searchable knowledge repository of `.md` files (backed by GitHub/database or Google Drive).
- Automatically ingests meeting transcripts/summaries and allows manual uploads of external artifacts (pitch decks, Word docs, blog posts).
- Front-end natural language querying across all historical transcripts and documents, governed by granular privacy/visibility permissions.

---

## 5. Secondary & Cross-Cutting Features

- **Offers & Needs (Wishes):** Integrated into user profiles (as a dedicated tab) and surfaced via a network-wide directory/dashboard thumbnail to match member resources with community requests.
- **Transparent Financial & Treasury Tracking:** Tracks both actual bank-account movements and conceptual ledger allocations (donations $\rightarrow$ treasury $\rightarrow$ specific funds $\rightarrow$ venture disbursements) with visual flow breakdowns.
- **Composable Page Builder:** A block-based, modular UI system allowing hosts and admins to customize pages using interchangeable widgets (e.g., Decision Logs, Calendars, Member Counters, Polls) while retaining global template updates.

---

## 6. Technical & Implementation Approach

- **Shared Data Models:** Built on polymorphic/generic entity types (`User`, `Org/Venture`, `Fund`, `Event`) shared with **IS App / IS Web**, extended with IV-specific metadata and tags.
- **AI-Assisted Development Workflow:** Developed collaboratively using GitHub repositories and AI coding tools (Claude Code / Antigravity) utilizing standardized repository templates and setup scripts.
