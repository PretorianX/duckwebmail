"""Store one Plus order. The password column is cleared after the mailbox exists."""

from __future__ import annotations

import sqlite3
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass


@dataclass(frozen=True)
class Order:
    id: str
    mailbox: str
    given_name: str
    surname: str
    phone: str
    restoration_mailbox: str
    billing: str
    status: str
    stripe_session_id: str | None


class OrderStore:
    def __init__(self, path: str) -> None:
        self._path = path
        self._lock = threading.Lock()
        with self._connect() as db:
            db.execute(
                """
                CREATE TABLE IF NOT EXISTS orders (
                    id TEXT PRIMARY KEY,
                    mailbox TEXT NOT NULL,
                    given_name TEXT NOT NULL,
                    surname TEXT NOT NULL,
                    phone TEXT NOT NULL,
                    restoration_mailbox TEXT NOT NULL,
                    billing TEXT NOT NULL,
                    status TEXT NOT NULL,
                    stripe_session_id TEXT,
                    password TEXT
                )
                """
            )

    def save(self, order: Order, password: str | None) -> None:
        with self._lock, self._connect() as db:
            db.execute(
                """
                INSERT INTO orders (
                    id, mailbox, given_name, surname, phone, restoration_mailbox,
                    billing, status, stripe_session_id, password
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    order.id,
                    order.mailbox,
                    order.given_name,
                    order.surname,
                    order.phone,
                    order.restoration_mailbox,
                    order.billing,
                    order.status,
                    order.stripe_session_id,
                    password,
                ),
            )

    def get(self, order_id: str) -> Order | None:
        with self._lock, self._connect() as db:
            row = db.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        return _order(row) if row else None

    def password_for(self, order_id: str) -> str | None:
        with self._lock, self._connect() as db:
            row = db.execute("SELECT password FROM orders WHERE id = ?", (order_id,)).fetchone()
        if row is None or row["password"] is None:
            return None
        return str(row["password"])

    def attach_session(self, order_id: str, session_id: str) -> None:
        with self._lock, self._connect() as db:
            db.execute(
                "UPDATE orders SET stripe_session_id = ? WHERE id = ?",
                (session_id, order_id),
            )

    def mark_paid(self, order_id: str) -> None:
        with self._lock, self._connect() as db:
            db.execute(
                "UPDATE orders SET status = 'paid', password = NULL WHERE id = ?",
                (order_id,),
            )

    def delete(self, order_id: str) -> None:
        with self._lock, self._connect() as db:
            db.execute("DELETE FROM orders WHERE id = ?", (order_id,))

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        db = sqlite3.connect(self._path)
        db.row_factory = sqlite3.Row
        try:
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()


def _order(row: sqlite3.Row) -> Order:
    return Order(
        id=row["id"],
        mailbox=row["mailbox"],
        given_name=row["given_name"],
        surname=row["surname"],
        phone=row["phone"],
        restoration_mailbox=row["restoration_mailbox"],
        billing=row["billing"],
        status=row["status"],
        stripe_session_id=row["stripe_session_id"],
    )
