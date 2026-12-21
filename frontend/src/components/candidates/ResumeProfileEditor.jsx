import { useState } from 'react'

function nullableText(value) {
  return value.trim() ? value.trim() : null
}

function splitText(value) {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function emptyEmployment() {
  return {
    title: '',
    company: '',
    startDate: '',
    endDate: '',
    isCurrent: '',
    summary: '',
  }
}

function emptyEducation() {
  return {
    institution: '',
    degree: '',
    fieldOfStudy: '',
    startDate: '',
    endDate: '',
  }
}

function emptyProject() {
  return {
    name: '',
    description: '',
    technologies: '',
  }
}

function emptyCertification() {
  return {
    name: '',
    issuer: '',
    issueDate: '',
    expiryDate: '',
  }
}

function toEditorValues(profile) {
  return {
    professionalSummary: profile.professionalSummary || '',
    currentRole: {
      title: profile.currentRole?.title || '',
      company: profile.currentRole?.company || '',
    },
    totalExperienceYears:
      profile.totalExperienceYears === null
        ? ''
        : String(profile.totalExperienceYears ?? ''),
    skills: (profile.skills || []).join(', '),
    employmentHistory: (profile.employmentHistory || []).map((item) => ({
      title: item.title || '',
      company: item.company || '',
      startDate: item.startDate || '',
      endDate: item.endDate || '',
      isCurrent: item.isCurrent === null
        ? ''
        : String(Boolean(item.isCurrent)),
      summary: item.summary || '',
    })),
    education: (profile.education || []).map((item) => ({
      institution: item.institution || '',
      degree: item.degree || '',
      fieldOfStudy: item.fieldOfStudy || '',
      startDate: item.startDate || '',
      endDate: item.endDate || '',
    })),
    projects: (profile.projects || []).map((item) => ({
      name: item.name || '',
      description: item.description || '',
      technologies: (item.technologies || []).join(', '),
    })),
    achievements: (profile.achievements || []).join(', '),
    certifications: (profile.certifications || []).map((item) => ({
      name: item.name || '',
      issuer: item.issuer || '',
      issueDate: item.issueDate || '',
      expiryDate: item.expiryDate || '',
    })),
  }
}

function toProfile(values) {
  const totalExperienceYears = values.totalExperienceYears.trim()
    ? Number(values.totalExperienceYears)
    : null

  return {
    professionalSummary: nullableText(values.professionalSummary),
    currentRole: {
      title: nullableText(values.currentRole.title),
      company: nullableText(values.currentRole.company),
    },
    totalExperienceYears,
    skills: splitText(values.skills),
    employmentHistory: values.employmentHistory.map((item) => ({
      title: nullableText(item.title),
      company: nullableText(item.company),
      startDate: nullableText(item.startDate),
      endDate: nullableText(item.endDate),
      isCurrent: item.isCurrent === ''
        ? null
        : item.isCurrent === 'true',
      summary: nullableText(item.summary),
    })),
    education: values.education.map((item) => ({
      institution: nullableText(item.institution),
      degree: nullableText(item.degree),
      fieldOfStudy: nullableText(item.fieldOfStudy),
      startDate: nullableText(item.startDate),
      endDate: nullableText(item.endDate),
    })),
    projects: values.projects.map((item) => ({
      name: nullableText(item.name),
      description: nullableText(item.description),
      technologies: splitText(item.technologies),
    })),
    achievements: splitText(values.achievements),
    certifications: values.certifications.map((item) => ({
      name: nullableText(item.name),
      issuer: nullableText(item.issuer),
      issueDate: nullableText(item.issueDate),
      expiryDate: nullableText(item.expiryDate),
    })),
  }
}

function ArrayActions({ onAdd, onRemove, canRemove }) {
  return (
    <div className="flex gap-2">
      <button
        type="button"
        onClick={onAdd}
        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
      >
        Add
      </button>
      {canRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
        >
          Remove
        </button>
      )}
    </div>
  )
}

export function ResumeProfileEditor({
  profile,
  busy,
  onSave,
  onCancel,
}) {
  const [values, setValues] = useState(() => toEditorValues(profile))
  const [validationError, setValidationError] = useState('')

  function updateField(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
    setValidationError('')
  }

  function updateCurrentRole(field, value) {
    setValues((current) => ({
      ...current,
      currentRole: {
        ...current.currentRole,
        [field]: value,
      },
    }))
    setValidationError('')
  }

  function updateArrayItem(field, index, key, value) {
    setValues((current) => ({
      ...current,
      [field]: current[field].map((item, itemIndex) =>
        itemIndex === index ? { ...item, [key]: value } : item
      ),
    }))
    setValidationError('')
  }

  function addArrayItem(field, emptyItem) {
    setValues((current) => ({
      ...current,
      [field]: [...current[field], emptyItem()],
    }))
  }

  function removeArrayItem(field, index) {
    setValues((current) => ({
      ...current,
      [field]: current[field].filter((_, itemIndex) => itemIndex !== index),
    }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const experience = values.totalExperienceYears.trim()
      ? Number(values.totalExperienceYears)
      : null

    if (experience !== null
        && (!Number.isFinite(experience) || experience < 0 || experience > 80)) {
      setValidationError('Experience must be between 0 and 80 years.')
      return
    }

    const success = await onSave(toProfile(values))
    if (success) {
      onCancel()
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {validationError && (
        <p role="alert" className="text-sm text-rose-700">
          {validationError}
        </p>
      )}

      <label className="block text-sm font-medium text-slate-700">
        Professional summary
        <textarea
          value={values.professionalSummary}
          onChange={(event) => updateField('professionalSummary', event.target.value)}
          maxLength={5000}
          rows={4}
          className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
        />
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium text-slate-700">
          Current role
          <input
            value={values.currentRole.title}
            onChange={(event) => updateCurrentRole('title', event.target.value)}
            maxLength={200}
            className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Current company
          <input
            value={values.currentRole.company}
            onChange={(event) => updateCurrentRole('company', event.target.value)}
            maxLength={200}
            className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Experience (years)
          <input
            value={values.totalExperienceYears}
            onChange={(event) => updateField('totalExperienceYears', event.target.value)}
            type="number"
            min={0}
            max={80}
            step={1}
            className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
          />
        </label>
      </div>

      <label className="block text-sm font-medium text-slate-700">
        Skills (comma separated)
        <input
          value={values.skills}
          onChange={(event) => updateField('skills', event.target.value)}
          className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
        />
      </label>

      <section>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-950">Employment history</h3>
          <ArrayActions
            onAdd={() => addArrayItem('employmentHistory', emptyEmployment)}
            onRemove={null}
          />
        </div>
        <div className="mt-3 space-y-4">
          {values.employmentHistory.map((item, index) => (
            <article key={index} className="rounded-xl border border-slate-200 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ['title', 'Title'],
                  ['company', 'Company'],
                  ['startDate', 'Start date'],
                  ['endDate', 'End date'],
                ].map(([key, label]) => (
                  <label key={key} className="text-xs font-medium text-slate-600">
                    {label}
                    <input
                      value={item[key]}
                      onChange={(event) =>
                        updateArrayItem('employmentHistory', index, key, event.target.value)
                      }
                      className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                    />
                  </label>
                ))}
                <label className="text-xs font-medium text-slate-600">
                  Current role
                  <select
                    value={item.isCurrent}
                    onChange={(event) =>
                      updateArrayItem(
                        'employmentHistory',
                        index,
                        'isCurrent',
                        event.target.value,
                      )
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                  >
                    <option value="">Unknown</option>
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </select>
                </label>
              </div>
              <label className="mt-3 block text-xs font-medium text-slate-600">
                Summary
                <textarea
                  value={item.summary}
                  onChange={(event) =>
                    updateArrayItem('employmentHistory', index, 'summary', event.target.value)
                  }
                  rows={3}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </label>
              <div className="mt-3">
                <ArrayActions
                  onAdd={() => addArrayItem('employmentHistory', emptyEmployment)}
                  onRemove={() => removeArrayItem('employmentHistory', index)}
                  canRemove
                />
              </div>
            </article>
          ))}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-950">Education</h3>
          <ArrayActions
            onAdd={() => addArrayItem('education', emptyEducation)}
            onRemove={null}
          />
        </div>
        <div className="mt-3 space-y-4">
          {values.education.map((item, index) => (
            <article key={index} className="rounded-xl border border-slate-200 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ['institution', 'Institution'],
                  ['degree', 'Degree'],
                  ['fieldOfStudy', 'Field of study'],
                  ['startDate', 'Start date'],
                  ['endDate', 'End date'],
                ].map(([key, label]) => (
                  <label key={key} className="text-xs font-medium text-slate-600">
                    {label}
                    <input
                      value={item[key]}
                      onChange={(event) =>
                        updateArrayItem('education', index, key, event.target.value)
                      }
                      className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                    />
                  </label>
                ))}
              </div>
              <div className="mt-3">
                <ArrayActions
                  onAdd={() => addArrayItem('education', emptyEducation)}
                  onRemove={() => removeArrayItem('education', index)}
                  canRemove
                />
              </div>
            </article>
          ))}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-950">Projects</h3>
          <ArrayActions
            onAdd={() => addArrayItem('projects', emptyProject)}
            onRemove={null}
          />
        </div>
        <div className="mt-3 space-y-4">
          {values.projects.map((item, index) => (
            <article key={index} className="rounded-xl border border-slate-200 p-4">
              <label className="block text-xs font-medium text-slate-600">
                Name
                <input
                  value={item.name}
                  onChange={(event) =>
                    updateArrayItem('projects', index, 'name', event.target.value)
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                />
              </label>
              <label className="mt-3 block text-xs font-medium text-slate-600">
                Description
                <textarea
                  value={item.description}
                  onChange={(event) =>
                    updateArrayItem('projects', index, 'description', event.target.value)
                  }
                  rows={3}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </label>
              <label className="mt-3 block text-xs font-medium text-slate-600">
                Technologies (comma separated)
                <input
                  value={item.technologies}
                  onChange={(event) =>
                    updateArrayItem('projects', index, 'technologies', event.target.value)
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                />
              </label>
              <div className="mt-3">
                <ArrayActions
                  onAdd={() => addArrayItem('projects', emptyProject)}
                  onRemove={() => removeArrayItem('projects', index)}
                  canRemove
                />
              </div>
            </article>
          ))}
        </div>
      </section>

      <label className="block text-sm font-medium text-slate-700">
        Achievements (comma separated)
        <input
          value={values.achievements}
          onChange={(event) => updateField('achievements', event.target.value)}
          className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
        />
      </label>

      <section>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-950">Certifications</h3>
          <ArrayActions
            onAdd={() => addArrayItem('certifications', emptyCertification)}
            onRemove={null}
          />
        </div>
        <div className="mt-3 space-y-4">
          {values.certifications.map((item, index) => (
            <article key={index} className="rounded-xl border border-slate-200 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ['name', 'Name'],
                  ['issuer', 'Issuer'],
                  ['issueDate', 'Issue date'],
                  ['expiryDate', 'Expiry date'],
                ].map(([key, label]) => (
                  <label key={key} className="text-xs font-medium text-slate-600">
                    {label}
                    <input
                      value={item[key]}
                      onChange={(event) =>
                        updateArrayItem('certifications', index, key, event.target.value)
                      }
                      className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                    />
                  </label>
                ))}
              </div>
              <div className="mt-3">
                <ArrayActions
                  onAdd={() => addArrayItem('certifications', emptyCertification)}
                  onRemove={() => removeArrayItem('certifications', index)}
                  canRemove
                />
              </div>
            </article>
          ))}
        </div>
      </section>

      <div className="flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy}
          className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
        >
          {busy ? 'Saving...' : 'Save HR Review'}
        </button>
      </div>
    </form>
  )
}
