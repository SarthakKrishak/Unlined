import type { DiagramKind } from '../../shared/types.ts';
export const KINDS: { kind: DiagramKind; name: string; about: string; icon: string }[] = [
  { kind: 'flow', name: 'Flowchart', about: 'Steps, decisions and loops', icon: 'workflow' },
  { kind: 'cloud', name: 'Architecture', about: 'Services and how they connect', icon: 'cloud' },
  { kind: 'erd', name: 'Data model', about: 'Tables, columns and relations', icon: 'database' },
  { kind: 'sequence', name: 'Sequence', about: 'Messages between parts over time', icon: 'arrow-left-right' },
  { kind: 'bpmn', name: 'Process', about: 'Work moving across teams', icon: 'route' },
];
export const STARTERS: Record<DiagramKind, string> = {
  flow: `title Bug report triage
direction right

New report [shape: oval, icon: inbox, color: teal]
Reproducible? [shape: diamond, color: yellow]
Ask for details [icon: message-circle]

Fix [color: blue] {
  Write failing test [icon: flask-conical]
  Patch [icon: wrench]
  Review [icon: eye]
}
Ship it [shape: oval, icon: rocket, color: green]

New report > Reproducible?
Reproducible? > Ask for details: no
Ask for details --> New report
Reproducible? > Write failing test: yes
Write failing test > Patch > Review
Review > Ship it: approved
`,
  cloud: `title Photo upload service
direction right

Phone app [icon: smartphone]
CDN [icon: aws-cloudfront]

Backend [color: blue] {
  Gateway [icon: aws-api-gateway]
  Workers [color: orange] {
    Resize [icon: aws-lambda]
    Tag faces [icon: aws-rekognition]
  }
  Jobs [icon: aws-sqs]
}
Storage [color: green] {
  Originals [icon: aws-s3]
  Catalogue [icon: aws-dynamodb]
}

Phone app > Gateway: upload
Gateway > Originals, Jobs
Jobs > Resize, Tag faces
Resize > Originals: thumbnails
Tag faces > Catalogue
Phone app < CDN: view
CDN < Originals
`,
  erd: `title Library lending

members [icon: user, color: blue] {
  id uuid pk
  name text
  email text unique
  joined_on date
}
books [icon: book-open, color: teal] {
  id uuid pk
  title text
  author text
  shelf_id uuid fk
}
loans [icon: calendar-clock, color: orange] {
  id uuid pk
  member_id uuid fk
  book_id uuid fk
  due_on date
  returned_on date
}
shelves [icon: library, color: violet] {
  id uuid pk
  room text
}

loans.member_id > members.id
loans.book_id > books.id
books.shelf_id > shelves.id
`,
  sequence: `title Signing in with a code
autoNumber on

Person [icon: user, color: teal]
App [icon: smartphone, color: blue]
Auth [icon: key-round, color: violet]
Mail [icon: mail, color: orange]

Person > App: Enter email
App > Auth: Request code
activate Auth
Auth > Mail: Send six digits
Mail --> Person: Code arrives
Person > App: Type code
App > Auth: Check code
alt [label: code matches] {
  Auth --> App: Session token
  App > Person: Welcome back
}
else [label: wrong or expired, color: red] {
  Auth --> App: Rejected
  App > Person: Try again
}
deactivate Auth
`,
  bpmn: `title Holiday request

Company {
  Employee {
    Need a break [type: event, icon: sun]
    Fill in dates [icon: calendar]
    Get answer [type: event, icon: mail]
  }
  Team lead {
    Check cover [icon: users]
    Enough people? [type: gateway]
    Suggest other dates [icon: message-circle]
  }
  Payroll {
    Record leave [icon: file-check]
  }
}

Need a break > Fill in dates > Check cover > Enough people?
Enough people? > Record leave: yes
Enough people? > Suggest other dates: no
Suggest other dates --> Fill in dates
Record leave > Get answer
`,
};
/** Short reference shown beside the code. */
export const GUIDE: Record<DiagramKind, [string, string][]> = {
  flow: [['Name [shape: diamond, icon: flag, color: blue]', 'A step with its look'], ['A > B: label', 'Arrow. Also < <> - -- --> <--'], ['A > B, C', 'One to many'], ['A > B > C', 'A chain'], ['Group { A, B }', 'A box around steps'], ['direction down', 'right, left, up or down'], ['legend { [color: red, label: Risk] }', 'A key']],
  cloud: [['API [icon: aws-lambda]', 'A service'], ['VPC [color: blue] { API, DB }', 'A boundary. They can nest'], ['API > DB: reads', 'Arrow. Also < <> - -- -->'], ['connectorStyle arc', 'elbow, straight or arc'], ['A > B: [color: green]', 'Style the line itself']],
  erd: [['users { id uuid pk }', 'name, type, then notes'], ['a.x > b.y', 'Many to one'], ['a.x < b.y', 'One to many'], ['a - b', 'One to one'], ['a <> b', 'Many to many'], ['notation crows-foot', 'or chen']],
  sequence: [['A > B: message', 'Also < <> - -- -->'], ['loop [label: each item] { … }', 'loop, alt/else, opt, par/and, break'], ['activate A', 'and deactivate A'], ['order B, A', 'Set the column order'], ['autoNumber on', 'on, nested or off']],
  bpmn: [['Team { Role { Step } }', 'Pool, lane, step'], ['Done [type: event]', 'activity, event or gateway'], ['A > B: label', 'Write these after the pools'], ['layout compact', 'Pack steps to the left'], ['direction down', 'Vertical lanes']],
};
