import { useState } from 'react'
import { api } from '../api/client.js'
import { Card, FormModal, PageState, Table, toast, useApi } from './ui.jsx'

// Table + add/edit form over one API collection that returns { items }.
export default function CrudList({ title, sub, path, cols, fields, canEdit = true, defaults = {}, toForm = (r) => r, fromForm = (v) => v, addLabel = 'Add', openAdd = false, extraActions, rowActions, canDelete = true, filterRows = (r) => r, onSaved }) {
  const { data, loading, error, reload, updateData } = useApi(path)
  const [edit, setEdit] = useState(() => canEdit && fields && openAdd ? { ...defaults } : null)
  const base = path.split('?')[0]
  const rows = filterRows(data?.items || [])
  return (
    <Card title={title} sub={sub} actions={<>{extraActions?.(reload)}{canEdit && fields && <button className="btn sm pri" onClick={() => setEdit({ ...defaults })}>{addLabel}</button>}</>}>
      <PageState loading={loading} error={error}>
        <Table rows={rows} cols={rowActions ? [...cols, { k: '_act', l: '', render: (r) => rowActions(r, reload) }] : cols} onRow={canEdit && fields ? (r) => setEdit(toForm(r)) : undefined} />
      </PageState>
      {edit && (
        <FormModal
          title={edit._id ? `Edit` : addLabel}
          initial={edit}
          fields={typeof fields === 'function' ? fields(edit) : fields}
          onClose={() => setEdit(null)}
          onDelete={edit._id && canDelete ? () => api.del(`${base}/${edit._id}`).then(reload) : undefined}
          onSubmit={async (v) => {
            const body = fromForm(v)
            const result = edit._id ? await api.patch(`${base}/${edit._id}`, body) : await api.post(base, body)
            if (result?.item) updateData((current) => ({
              ...current,
              items: edit._id
                ? current.items.map((row) => row._id === edit._id ? { ...row, ...result.item } : row)
                : path === base ? [result.item, ...current.items] : current.items,
            }))
            toast('Saved')
            reload()
            if (onSaved) await onSaved()
          }}
        />
      )}
    </Card>
  )
}
