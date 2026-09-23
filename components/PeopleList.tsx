"use client";
import Link from "next/link";
import { ProfileAvatar } from "@/components/ProfilePage";
export type Person = {
  username: string;
  displayName: string;
  bio: string;
  records: number;
  avatar?: string;
};
export default function PeopleList({ people }: { people: Person[] }) {
  return (
    <div className="people-list">
      {people.map((person) => (
        <Link
          key={person.username}
          href={`/u/${person.username}`}
          className="person-row"
        >
          <ProfileAvatar
            src={person.avatar}
            name={person.displayName || person.username}
          />
          <span>
            <strong>{person.displayName || person.username}</strong>
            <span className="muted">
              @{person.username} · {person.records} records
            </span>
          </span>
          <span aria-hidden="true">↗</span>
        </Link>
      ))}
    </div>
  );
}
